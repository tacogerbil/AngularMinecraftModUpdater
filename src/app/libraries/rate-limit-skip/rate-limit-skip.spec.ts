import {
  DEFAULT_ITEM_CAP,
  ITEM_CAP_STORAGE_KEY,
  readItemCap,
  scanButtonLabel,
  SkipQueue,
  skippedMessage,
  splitByCap
} from './rate-limit-skip';

const files = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `f${i}.jar` }));
const hashes = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `h${i}`, modpackFile: 'Pack' }));
const storageWith = (value: string | null) => ({
  getItem: (key: string) => (key === ITEM_CAP_STORAGE_KEY ? value : null)
});

describe('readItemCap', () => {
  it('defaults to 290 without storage or a value', () => {
    expect(readItemCap(null)).toBe(DEFAULT_ITEM_CAP);
    expect(readItemCap(storageWith(null))).toBe(290);
  });

  it('takes a lower override', () => {
    expect(readItemCap(storageWith('100'))).toBe(100);
  });

  it('ignores junk, zero, negatives and values above the default', () => {
    for (const bad of ['abc', '0', '-5', '1.5', '999']) {
      expect(readItemCap(storageWith(bad))).toBe(290);
    }
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      }
    };
    expect(readItemCap(broken)).toBe(290);
  });
});

describe('splitByCap', () => {
  it('keeps everything when it fits', () => {
    const split = splitByCap(files(3), hashes(2), 5);
    expect(split.files.length).toBe(3);
    expect(split.hashes.length).toBe(2);
    expect(split.skippedFiles).toEqual([]);
    expect(split.skippedHashes).toEqual([]);
  });

  it('splits dropped files only', () => {
    const split = splitByCap(files(10), [], 4);
    expect(split.files.length).toBe(4);
    expect(split.skippedFiles.map((f) => f.name)).toEqual(
      files(10)
        .slice(4)
        .map((f) => f.name)
    );
    expect(split.hashes).toEqual([]);
  });

  it('splits pack hash items only', () => {
    const split = splitByCap([], hashes(10), 4);
    expect(split.hashes.length).toBe(4);
    expect(split.skippedHashes.length).toBe(6);
  });

  it('shares the cap between both kinds and loses nothing', () => {
    const split = splitByCap(files(30), hashes(70), 50);
    expect(split.files.length + split.hashes.length).toBe(50);
    expect(split.hashes.length).toBe(35);
    expect(split.skippedFiles.length + split.files.length).toBe(30);
    expect(split.skippedHashes.length + split.hashes.length).toBe(70);
  });
});

describe('SkipQueue', () => {
  it('lists names for both kinds', () => {
    const queue = new SkipQueue();
    queue.add(files(1), hashes(1));
    expect(queue.names).toEqual(['f0.jar', '[Pack] h0']);
    expect(queue.size).toBe(2);
  });

  it('take() returns at most the cap and keeps the rest', () => {
    const queue = new SkipQueue();
    queue.add(files(6), hashes(4));
    const first = queue.take(4);
    expect(first.files.length + first.hashes.length).toBe(4);
    expect(queue.size).toBe(6);
    const second = queue.take(100);
    expect(second.files.length + second.hashes.length).toBe(6);
    expect(queue.size).toBe(0);
    expect(queue.names).toEqual([]);
  });

  it('knows its files and clears', () => {
    const queue = new SkipQueue();
    const [file] = files(1);
    queue.add([file], []);
    expect(queue.has(file)).toBeTrue();
    queue.clear();
    expect(queue.has(file)).toBeFalse();
  });
});

describe('texts', () => {
  it('words the toast', () => {
    expect(skippedMessage(12)).toBe(
      '12 skipped to avoid the rate limit — scan them below when the limit resets'
    );
  });

  it('shows the wait only while the limit has not reset', () => {
    expect(scanButtonLabel(null)).toBe('Scan these');
    expect(scanButtonLabel(0)).toBe('Scan these');
    expect(scanButtonLabel(42)).toBe('Scan these (wait 42s)');
  });
});
