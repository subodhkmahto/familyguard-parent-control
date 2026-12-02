// RFC 6455 Compliant Native WebSocket Hub for FamilyGuard
import * as http from 'http';
import * as crypto from 'crypto';
import { EventEmitter } from 'events';
import { CryptoUtil } from './crypto.ts';
import { CONFIG } from './config.ts';
import { Database } from './database.ts';
import type { CommandStatus } from './types.ts';

export interface WsClient {
  id: string;
  socket: any;
  role: 'PARENT' | 'CHILD_DEVICE';
  familyId: string;
  entityId: string; // userId or deviceId
  isAlive: boolean;
  send: (data: any) => void;
}

export class WebSocketHub extends EventEmitter {
  private static instance: WebSocketHub;
  private clients: Map<string, WsClient> = new Map();

  public static getInstance(): WebSocketHub {
    if (!WebSocketHub.instance) {
      WebSocketHub.instance = new WebSocketHub();
    }
    return WebSocketHub.instance;
  }

  public attach(server: http.Server): void {
    server.on('upgrade', (req, socket, head) => {
      this.handleUpgrade(req, socket, head);
    });

    // Heartbeat check every 30 seconds
    const heartbeatTimer = setInterval(() => {
      for (const [id, client] of this.clients.entries()) {
        if (!client.isAlive) {
          try {
            client.socket.destroy();
          } catch (_) {}
          this.clients.delete(id);
          continue;
        }
        client.isAlive = false;
        try {
          this.sendFrame(client.socket, 0x9, Buffer.alloc(0)); // Ping frame
        } catch (_) {
          this.clients.delete(id);
        }
      }
    }, 30000);
    heartbeatTimer.unref();
  }

  public handleUpgrade(req: http.IncomingMessage, socket: any, head: Buffer = Buffer.alloc(0)): void {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n',
    ];

    socket.write(responseHeaders.join('\r\n'));

    const clientId = CryptoUtil.generateId();
    let authenticated = false;
    let clientObj: WsClient | null = null;

    socket.on('data', (buffer: Buffer) => {
      this.parseFrames(buffer, (opcode, payload) => {
        if (opcode === 0x8) {
          // Close frame
          socket.end();
          if (clientObj) this.clients.delete(clientId);
        } else if (opcode === 0x9) {
          // Ping -> Pong
          this.sendFrame(socket, 0xa, payload);
        } else if (opcode === 0xa) {
          // Pong response
          if (clientObj) clientObj.isAlive = true;
        } else if (opcode === 0x1) {
          // Text frame
          try {
            const msg = JSON.parse(payload.toString('utf8'));
            this.handleMessage(clientId, msg, socket, (authData) => {
              authenticated = true;
              clientObj = authData;
            });
          } catch (e) {
            console.error('WS JSON parse error:', e);
          }
        }
      });
    });

    socket.on('close', () => {
      if (clientObj) {
        this.clients.delete(clientId);
        this.emit('client_disconnected', clientObj);
      }
    });

    socket.on('error', () => {
      if (clientObj) this.clients.delete(clientId);
    });
  }

  private handleMessage(
    clientId: string,
    msg: any,
    socket: any,
    onAuthSuccess: (client: WsClient) => void
  ): void {
    if (msg.type === 'AUTH') {
      const token = msg.token;
      // Try verifying parent token
      const parentVerify = CryptoUtil.verifyJwt<any>(token, CONFIG.JWT_SECRET);
      if (parentVerify.valid && parentVerify.payload && parentVerify.payload.role !== 'CHILD_DEVICE') {
        const targetFamilyId = msg.familyId || parentVerify.payload.familyId;
        if (targetFamilyId) {
          const db = Database.getDb();
          const member = db.prepare('SELECT 1 FROM family_members WHERE family_id = ? AND user_id = ?').get(targetFamilyId, parentVerify.payload.sub);
          if (!member) {
            this.sendJson(socket, { type: 'AUTH_FAILED', error: 'Forbidden: You do not have access to this family' });
            socket.destroy();
            return;
          }
        }

        const client: WsClient = {
          id: clientId,
          socket,
          role: 'PARENT',
          familyId: targetFamilyId || 'UNASSIGNED',
          entityId: parentVerify.payload.sub,
          isAlive: true,
          send: (data: any) => this.sendJson(socket, data),
        };
        this.clients.set(clientId, client);
        onAuthSuccess(client);
        client.send({ type: 'AUTH_SUCCESS', role: 'PARENT', clientId });
        this.emit('client_connected', client);
        return;
      }

      // Try verifying child device token
      const deviceVerify = CryptoUtil.verifyJwt<any>(token, CONFIG.DEVICE_SECRET_KEY);
      if (deviceVerify.valid && deviceVerify.payload) {
        if (deviceVerify.payload.role !== 'CHILD_DEVICE') {
          this.sendJson(socket, { type: 'AUTH_FAILED', error: 'Invalid token role: Expected CHILD_DEVICE' });
          socket.destroy();
          return;
        }

        const devId = deviceVerify.payload.sub;
        const devFamilyId = deviceVerify.payload.familyId;
        if (!devId || !devFamilyId || typeof devId !== 'string' || typeof devFamilyId !== 'string') {
          this.sendJson(socket, { type: 'AUTH_FAILED', error: 'Malformed device token claims' });
          socket.destroy();
          return;
        }

        // Prevent client-side parameter override of signed familyId
        if (msg.familyId && msg.familyId !== devFamilyId) {
          this.sendJson(socket, { type: 'AUTH_FAILED', error: 'Forbidden: Device token family mismatch' });
          socket.destroy();
          return;
        }

        // Database validation: Ensure device still exists in database and is active for that family
        const db = Database.getDb();
        const activeDevice = db.prepare('SELECT 1 FROM devices WHERE id = ? AND family_id = ?').get(devId, devFamilyId);
        if (!activeDevice) {
          this.sendJson(socket, { type: 'AUTH_FAILED', error: 'Device is not registered or has been revoked/unpaired' });
          socket.destroy();
          return;
        }

        const client: WsClient = {
          id: clientId,
          socket,
          role: 'CHILD_DEVICE',
          familyId: devFamilyId,
          entityId: devId,
          isAlive: true,
          send: (data: any) => this.sendJson(socket, data),
        };
        this.clients.set(clientId, client);
        onAuthSuccess(client);
        client.send({ type: 'AUTH_SUCCESS', role: 'CHILD_DEVICE', clientId });
        this.emit('client_connected', client);
        return;
      }

      this.sendJson(socket, { type: 'AUTH_FAILED', error: 'Invalid authentication token' });
      socket.destroy();
      return;
    }

    const currentClient = this.clients.get(clientId);
    if (!currentClient) {
      this.sendJson(socket, { type: 'ERROR', error: 'Unauthenticated connection' });
      return;
    }

    // Process authenticated commands & signaling
    this.routeMessage(currentClient, msg);
  }

  private routeMessage(sender: WsClient, msg: any): void {
    if (msg.type === 'DEVICE_COMMAND') {
      // Parent sends command to child device
      this.forwardToDevice(sender.familyId, msg.targetDeviceId, {
        type: 'COMMAND_DISPATCH',
        commandId: msg.commandId || CryptoUtil.generateId(),
        action: msg.action,
        payload: msg.payload,
        status: 'PENDING' as CommandStatus,
        timestamp: new Date().toISOString(),
      });
    } else if (msg.type === 'COMMAND_STATUS_UPDATE') {
      // Child device reports status progression
      this.broadcastToFamilyParents(sender.familyId, {
        type: 'COMMAND_STATUS_CHANGED',
        commandId: msg.commandId,
        deviceId: sender.entityId,
        status: msg.status as CommandStatus,
        details: msg.details,
        timestamp: new Date().toISOString(),
      });
    } else if (msg.type === 'REALTIME_LOCATION') {
      // Child device sends live coordinate
      this.broadcastToFamilyParents(sender.familyId, {
        type: 'LIVE_LOCATION_UPDATE',
        deviceId: sender.entityId,
        latitude: msg.latitude,
        longitude: msg.longitude,
        accuracy: msg.accuracy,
        timestamp: new Date().toISOString(),
      });
    } else if (msg.type === 'WEBRTC_SIGNAL') {
      // Peer signaling (Screen share, Video, Audio)
      if (sender.role === 'PARENT') {
        this.forwardToDevice(sender.familyId, msg.targetDeviceId, {
          type: 'WEBRTC_SIGNAL',
          from: sender.entityId,
          signal: msg.signal,
          sessionId: msg.sessionId,
        });
      } else {
        this.broadcastToFamilyParents(sender.familyId, {
          type: 'WEBRTC_SIGNAL',
          from: sender.entityId,
          signal: msg.signal,
          sessionId: msg.sessionId,
        });
      }
    }
  }

  public forwardToDevice(familyId: string, deviceId: string, payload: any): boolean {
    for (const client of this.clients.values()) {
      if (client.familyId === familyId && client.role === 'CHILD_DEVICE' && client.entityId === deviceId) {
        client.send(payload);
        return true;
      }
    }
    return false;
  }

  public broadcastToFamilyParents(familyId: string, payload: any): void {
    for (const client of this.clients.values()) {
      if ((client.familyId === familyId || client.familyId === 'ALL') && client.role === 'PARENT') {
        client.send(payload);
      }
    }
  }

  /**
   * Narrowly scoped revocation: Terminate active WebSocket connection for a specific uncoupled/revoked device
   */
  public disconnectDevice(familyId: string, deviceId: string): void {
    for (const [id, client] of this.clients.entries()) {
      if (client.familyId === familyId && client.role === 'CHILD_DEVICE' && client.entityId === deviceId) {
        try {
          this.sendJson(client.socket, { type: 'DEVICE_REVOKED', message: 'Device has been unpaired or revoked' });
          client.socket.destroy();
        } catch (_) {}
        this.clients.delete(id);
        this.emit('client_disconnected', client);
      }
    }
  }

  /**
   * Terminate all WebSocket connections for a family when the entire account is deleted under Right to be Forgotten
   */
  public disconnectFamily(familyId: string): void {
    for (const [id, client] of this.clients.entries()) {
      if (client.familyId === familyId) {
        try {
          this.sendJson(client.socket, { type: 'ACCOUNT_DELETED', message: 'Family account has been deleted' });
          client.socket.destroy();
        } catch (_) {}
        this.clients.delete(id);
        this.emit('client_disconnected', client);
      }
    }
  }

  private sendJson(socket: any, data: any): void {
    const jsonStr = JSON.stringify(data);
    this.sendFrame(socket, 0x1, Buffer.from(jsonStr, 'utf8'));
  }

  private sendFrame(socket: any, opcode: number, payload: Buffer): void {
    const len = payload.length;
    let header: Buffer;

    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len <= 65535) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }

    try {
      socket.write(Buffer.concat([header, payload]));
    } catch (_) {}
  }

  private parseFrames(buffer: Buffer, onFrame: (opcode: number, payload: Buffer) => void): void {
    let offset = 0;
    while (offset < buffer.length) {
      if (buffer.length - offset < 2) break;

      const byte1 = buffer[offset];
      const byte2 = buffer[offset + 1];
      const opcode = byte1 & 0x0f;
      const isMasked = (byte2 & 0x80) !== 0;
      let payloadLen = byte2 & 0x7f;
      offset += 2;

      if (payloadLen === 126) {
        if (buffer.length - offset < 2) break;
        payloadLen = buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (buffer.length - offset < 8) break;
        payloadLen = Number(buffer.readBigUInt64BE(offset));
        offset += 8;
      }

      let maskKey: Buffer | null = null;
      if (isMasked) {
        if (buffer.length - offset < 4) break;
        maskKey = buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      if (buffer.length - offset < payloadLen) break;

      const rawPayload = buffer.subarray(offset, offset + payloadLen);
      offset += payloadLen;

      let payload: Buffer;
      if (isMasked && maskKey) {
        payload = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = rawPayload[i] ^ maskKey[i % 4];
        }
      } else {
        payload = rawPayload;
      }

      onFrame(opcode, payload);
    }
  }
}
