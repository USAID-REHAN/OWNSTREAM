// A small TURN server (RFC 8656 over UDP) for one test on this PC. It checks the user name and the password like a real
// one, and passes on only what it is allowed to.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';

const COOKIE = 0x2112a442;
const REALM = 'ownstream.test';
const Type = { Binding: 0x001, Allocate: 0x003, Refresh: 0x004, Send: 0x016, Data: 0x017, CreatePermission: 0x008, ChannelBind: 0x009 };
const Attr = { Username: 0x06, Integrity: 0x08, Error: 0x09, Channel: 0x0c, Lifetime: 0x0d, Peer: 0x12, Data: 0x13, Realm: 0x14, Nonce: 0x15, Relayed: 0x16, Mapped: 0x20 };
const LIFETIME = 600;

/** The address of this PC in its network. Connecting a UDP socket sends nothing. */
function lanAddress() {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.once('error', reject);
    socket.connect(53, '192.0.2.1', () => {
      const { address } = socket.address();
      socket.close();
      resolve(address);
    });
  });
}

const attribute = (type, value) => {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(value.length, 2);
  return Buffer.concat([head, value, Buffer.alloc((4 - (value.length % 4)) % 4)]);
};
const uint32 = (value) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
};
function xorAddress({ address, port }) {
  const buffer = Buffer.alloc(8);
  buffer.writeUInt8(1, 1);
  buffer.writeUInt16BE(port ^ (COOKIE >>> 16), 2);
  buffer.writeUInt32BE((Buffer.from(address.split('.').map(Number)).readUInt32BE() ^ COOKIE) >>> 0, 4);
  return buffer;
}
function readAddress(buffer) {
  const address = [...uint32((buffer.readUInt32BE(4) ^ COOKIE) >>> 0)].join('.');
  return { address, port: buffer.readUInt16BE(2) ^ (COOKIE >>> 16) };
}
function header(type, length, id) {
  const buffer = Buffer.alloc(8);
  buffer.writeUInt16BE(type, 0);
  buffer.writeUInt16BE(length, 2);
  buffer.writeUInt32BE(COOKIE, 4);
  return Buffer.concat([buffer, id]);
}

export async function startFakeTurn() {
  const username = 'ownstream';
  const credential = randomBytes(12).toString('hex');
  const key = createHash('md5').update(`${username}:${REALM}:${credential}`).digest();
  const nonce = randomBytes(8).toString('hex');
  const host = await lanAddress();
  const clients = new Map();
  const seen = { refused: 0, relayedBytes: 0 };
  const server = createSocket('udp4');

  /** With integrity: the last 20 bytes prove that the sender knows the password. */
  const message = (type, id, attributes, signed) => {
    const body = Buffer.concat(attributes);
    if (!signed) return Buffer.concat([header(type, body.length, id), body]);
    const start = Buffer.concat([header(type, body.length + 24, id), body]);
    return Buffer.concat([start, attribute(Attr.Integrity, createHmac('sha1', key).update(start).digest())]);
  };
  const proves = (data, attributes) => {
    const at = attributes.get(Attr.Integrity);
    if (!at || attributes.get(Attr.Username)?.value.toString() !== username) return false;
    const signed = Buffer.from(data.subarray(0, at.offset));
    signed.writeUInt16BE(at.offset - 20 + 24, 2);
    return createHmac('sha1', key).update(signed).digest().equals(at.value);
  };

  async function allocate(from) {
    const relay = createSocket('udp4');
    await new Promise((resolve) => relay.bind(0, host, resolve));
    const client = { relay, allowed: new Set(), channels: new Map() };
    relay.on('error', () => undefined);
    relay.on('message', (data, peer) => {
      if (!client.allowed.has(peer.address)) return;
      seen.relayedBytes += data.length;
      const number = [...client.channels].find(([, to]) => to.address === peer.address && to.port === peer.port)?.[0];
      if (number === undefined) {
        const parts = [attribute(Attr.Peer, xorAddress(peer)), attribute(Attr.Data, data)];
        return server.send(message(Type.Data, randomBytes(12), parts), from.port, from.address);
      }
      const head = Buffer.alloc(4);
      head.writeUInt16BE(number, 0);
      head.writeUInt16BE(data.length, 2);
      server.send(Buffer.concat([head, data]), from.port, from.address);
    });
    return client;
  }

  const pass = (client, data, to) => {
    if (!client.allowed.has(to.address)) return;
    seen.relayedBytes += data.length;
    client.relay.send(data, to.port, to.address);
  };

  server.on('error', () => undefined);
  server.on('message', async (data, from) => {
    const name = `${from.address}:${from.port}`;
    let client = clients.get(name);
    if (data.length >= 4 && data[0] >= 0x40 && data[0] < 0x80) {
      const to = client?.channels.get(data.readUInt16BE(0));
      if (to) pass(client, data.subarray(4, 4 + data.readUInt16BE(2)), to);
      return;
    }
    if (data.length < 20 || data.readUInt32BE(4) !== COOKIE) return;
    const type = data.readUInt16BE(0);
    const id = data.subarray(8, 20);
    const attributes = new Map();
    for (let offset = 20; offset + 4 <= data.length; ) {
      const length = data.readUInt16BE(offset + 2);
      attributes.set(data.readUInt16BE(offset), { offset, value: data.subarray(offset + 4, offset + 4 + length) });
      offset += 4 + length + ((4 - (length % 4)) % 4);
    }
    const peer = () => readAddress(attributes.get(Attr.Peer).value);
    const answer = (parts, { error = false, signed = true } = {}) => server.send(message(type | (error ? 0x110 : 0x100), id, parts, signed), from.port, from.address);

    if (type === Type.Binding) return answer([attribute(Attr.Mapped, xorAddress(from))], { signed: false });
    if (type === Type.Send) return client && pass(client, attributes.get(Attr.Data).value, peer());
    if (!proves(data, attributes)) {
      seen.refused += 1;
      const code = Buffer.concat([Buffer.from([0, 0, 4, 1]), Buffer.from('Unauthorized')]);
      return answer([attribute(Attr.Error, code), attribute(Attr.Realm, Buffer.from(REALM)), attribute(Attr.Nonce, Buffer.from(nonce))], { error: true, signed: false });
    }
    if (type === Type.Allocate) {
      if (!client) clients.set(name, (client = await allocate(from)));
      const relayed = { address: host, port: client.relay.address().port };
      return answer([attribute(Attr.Relayed, xorAddress(relayed)), attribute(Attr.Mapped, xorAddress(from)), attribute(Attr.Lifetime, uint32(LIFETIME))]);
    }
    if (!client) return;
    if (type === Type.CreatePermission) client.allowed.add(peer().address);
    if (type === Type.ChannelBind) {
      client.allowed.add(peer().address);
      client.channels.set(attributes.get(Attr.Channel).value.readUInt16BE(0), peer());
    }
    answer(type === Type.Refresh ? [attribute(Attr.Lifetime, attributes.get(Attr.Lifetime)?.value ?? uint32(LIFETIME))] : []);
  });
  await new Promise((resolve) => server.bind(0, host, resolve));

  return {
    url: `turn:${host}:${server.address().port}?transport=udp`,
    username,
    credential,
    seen,
    stop() {
      for (const { relay } of clients.values()) relay.close();
      server.close();
    },
  };
}
