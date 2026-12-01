import type { IgorWebviewLog } from '@local-vscode/shared';
import { StringDecoder } from 'node:string_decoder';

/** Splits a stream into its (non-empty) lines, including those split across chunks */
export class LineSplitter {
  protected readonly decoder = new StringDecoder('utf8');
  /** The pieces of the line that hasn't ended yet */
  protected partial: string[] = [];

  /** Get the lines completed by this chunk */
  push(data: Buffer): string[] {
    const lines = this.decoder.write(data).split('\n');
    const last = lines.pop()!;
    if (lines.length) {
      lines[0] = this.partial.join('') + lines[0];
      this.partial = [];
    }
    if (last) this.partial.push(last);
    return lines.map(withoutReturn).filter(Boolean);
  }

  /** Get whatever is left, once the stream has ended */
  end(): string[] {
    const line = withoutReturn(this.partial.join('') + this.decoder.end());
    this.partial = [];
    return line ? [line] : [];
  }
}

function withoutReturn(line: string) {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/**
 * The latest logs of a run, and how many of them the view has been sent.
 * Consecutive identical logs are kept as a single entry.
 */
export class LogBuffer {
  readonly maxLogs: number;
  /** The number of messages (including repeats) no longer in the buffer */
  discarded = 0;
  protected entries: IgorWebviewLog[] = [];
  protected nextId = 0;
  /** The last entry that was sent, with the count that it had */
  protected sent = { id: -1, count: 0 };

  constructor(maxLogs: number) {
    this.maxLogs = maxLogs;
  }

  get logs(): readonly IgorWebviewLog[] {
    return this.entries;
  }

  /** The ID of the oldest entry */
  get firstId(): number {
    return this.entries[0]?.id ?? this.nextId;
  }

  add(kind: IgorWebviewLog['kind'], message: string) {
    const last = this.entries.at(-1);
    if (last?.kind === kind && last.message === message) {
      last.count++;
      return;
    }
    this.entries.push({ id: this.nextId++, kind, message, count: 1 });
    if (this.entries.length > this.maxLogs) {
      // More than needed, since moving all of the rest for every new log would be slow
      const excess = Math.max(1, Math.floor(this.maxLogs / 10));
      for (const { count } of this.entries.splice(0, excess)) {
        this.discarded += count;
      }
    }
  }

  /**
   * Get the next (oldest) entries to send, if there are any. The first can be
   * the last one that was already sent, if it has been repeated since.
   */
  takeBatch(max = 500): IgorWebviewLog[] | undefined {
    // IDs are consecutive, so can be used as positions
    let start = this.sent.id - this.firstId;
    if (start < 0) {
      // Nothing sent yet, or no longer in the buffer
      start = 0;
    } else if (this.entries[start].count === this.sent.count) {
      start++;
    }
    const batch = this.entries.slice(start, start + max);
    if (!batch.length) return;
    this.markSent(batch.at(-1)!);
    return batch;
  }

  /** For when the view is sent everything at once */
  markAllSent() {
    const last = this.entries.at(-1);
    if (last) this.markSent(last);
  }

  protected markSent({ id, count }: IgorWebviewLog) {
    this.sent = { id, count };
  }
}
