export type { writeJsonValueAsync };

declare const writeJsonValue: typeof import("../shared/episodes").writeJsonValue;

  function writeJsonValueAsync(key: string, value: unknown): Promise<void> {
    writeJsonValue(key, value);
    return Promise.resolve();
  }
