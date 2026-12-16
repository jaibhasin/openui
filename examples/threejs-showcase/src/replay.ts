/**
 * Replays a recorded model response as if it were streaming live.
 *
 * A recording is the model's real output, captured chunk by chunk with the time each chunk
 * arrived (scripts/record.ts). Replaying feeds the renderer the same growing text at the same
 * moments, so a demo shows true streaming behaviour without calling the model.
 */

/** The saved format of one captured model response. */
export interface Recording {
  title: string;
  prompt: string;
  model: string;
  /** Each chunk's text (a delta) and when it arrived, in ms since the request started. */
  chunks: { t: number; text: string }[];
}

/**
 * Feed `recording` to `onChunk` at its recorded times (divided by `speed`): each call gets the
 * full text so far with isStreaming=true, and a final call gets the whole text with false.
 */
export function replay(
  recording: Recording,
  onChunk: (text: string, isStreaming: boolean) => void,
  speed = 1,
): { stop(): void } {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let stopped = false;
  let text = "";
  const s = speed > 0 ? speed : 1;
  const last = recording.chunks.at(-1)?.t ?? 0;

  recording.chunks.forEach((chunk) => {
    timers.push(
      setTimeout(() => {
        if (stopped) return;
        text += chunk.text;
        onChunk(text, true);
      }, chunk.t / s),
    );
  });
  timers.push(
    setTimeout(() => {
      if (stopped) return;
      onChunk(recording.chunks.map((c) => c.text).join(""), false);
    }, last / s),
  );

  return {
    stop() {
      stopped = true;
      for (const t of timers) clearTimeout(t);
    },
  };
}
