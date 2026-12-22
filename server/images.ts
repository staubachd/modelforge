import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

/** Eine Nutzernachricht mit Bildern vor dem Text (Streaming-Eingabe des SDK – ein reiner Text-Prompt kann keine Bilder tragen). */
export async function* withImages(text: string, images: string[], mediaType: "image/jpeg" | "image/png" = "image/jpeg"): AsyncIterable<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        ...images.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: mediaType, data } })),
        { type: "text" as const, text },
      ],
    },
  };
}
