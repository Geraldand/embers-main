import OBR from "@owlbear-rodeo/sdk";
import LZString from "lz-string";

export const STORY_SYNC_CHANNEL = "eu.armindo.embers/story-sync";
// 3200 UTF-16 chars stays safely under ~9.6 KB UTF-8 JSON per OBR broadcast packet
export const SAFE_BROADCAST_CHUNK_CHARS = 3200;

interface ChunkEnvelope {
    __isChunk: true;
    messageId: string;
    index: number;
    total: number;
    chunk: string;
}

interface ChunkBuffer {
    chunks: string[];
    received: number;
    total: number;
    createdAt: number;
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function createChunkedReceiver() {
    const buffers = new Map<string, ChunkBuffer>();

    const cleanupStale = (now: number) => {
        for (const [id, buf] of buffers.entries()) {
            if (now - buf.createdAt > 30000) {
                buffers.delete(id);
            }
        }
    };

    return function decodeBroadcastMessage<T = any>(rawData: unknown): T | null {
        let data: unknown = rawData;
        if (data && typeof data === "object" && (data as ChunkEnvelope).__isChunk === true) {
            const env = data as ChunkEnvelope;
            if (
                typeof env.messageId !== "string" ||
                typeof env.index !== "number" ||
                typeof env.total !== "number" ||
                env.total <= 0 ||
                env.index < 0 ||
                env.index >= env.total ||
                typeof env.chunk !== "string"
            ) {
                return null;
            }
            const now = Date.now();
            cleanupStale(now);

            let entry = buffers.get(env.messageId);
            if (!entry) {
                entry = {
                    chunks: new Array(env.total),
                    received: 0,
                    total: env.total,
                    createdAt: now
                };
                buffers.set(env.messageId, entry);
            }
            if (entry.chunks[env.index] === undefined) {
                entry.chunks[env.index] = env.chunk;
                entry.received++;
            }
            if (entry.received < entry.total) {
                return null;
            }
            data = entry.chunks.join("");
            buffers.delete(env.messageId);
        }

        if (typeof data === "string") {
            try {
                const decompressed = LZString.decompressFromUTF16(data);
                if (!decompressed) return null;
                return JSON.parse(decompressed) as T;
            } catch {
                return null;
            }
        }

        if (data && typeof data === "object") {
            return data as T;
        }
        return null;
    };
}

export async function sendCompressedBroadcast(
    channel: string,
    payload: unknown,
    options: { destination: "ALL" | "REMOTE" | "LOCAL" },
    chunkChars: number = SAFE_BROADCAST_CHUNK_CHARS
): Promise<void> {
    const compressed = LZString.compressToUTF16(JSON.stringify(payload));
    if (compressed.length <= chunkChars) {
        await OBR.broadcast.sendMessage(channel, compressed, options);
        return;
    }

    const messageId = `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`;
    const total = Math.ceil(compressed.length / chunkChars);

    for (let index = 0; index < total; index++) {
        const chunk = compressed.slice(index * chunkChars, (index + 1) * chunkChars);
        const envelope: ChunkEnvelope = {
            __isChunk: true,
            messageId,
            index,
            total,
            chunk
        };
        await OBR.broadcast.sendMessage(channel, envelope, options);
        if (index < total - 1) {
            await wait(12);
        }
    }
}
