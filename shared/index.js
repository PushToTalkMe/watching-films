import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import { ClientMessageSchema, ServerMessageSchema } from './gen/room_pb.js';

export * from './gen/room_pb.js';

/** encodeClient('ping', { ct: 1 }) → Uint8Array */
export const encodeClient = (kind, value) =>
  toBinary(ClientMessageSchema, create(ClientMessageSchema, { msg: { case: kind, value } }));

export const encodeServer = (kind, value) =>
  toBinary(ServerMessageSchema, create(ServerMessageSchema, { msg: { case: kind, value } }));

/** Returns { case, value } of the oneof, or null on garbage input. */
export function decodeClient(bytes) {
  try {
    return fromBinary(ClientMessageSchema, bytes).msg;
  } catch {
    return null;
  }
}

export function decodeServer(bytes) {
  try {
    return fromBinary(ServerMessageSchema, bytes).msg;
  } catch {
    return null;
  }
}
