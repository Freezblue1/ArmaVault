import { describe, expect, it } from 'vitest';
import { commonsThumb } from '../../../src/ui/wiki/PictureStrip';

describe('commonsThumb', () => {
  it('builds Commons’ small copy of an original', () => {
    expect(commonsThumb('https://upload.wikimedia.org/wikipedia/commons/9/9e/T-34.jpg?utm_source=x'))
      .toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/9/9e/T-34.jpg/250px-T-34.jpg');
  });

  it('resizes a scaled copy from thumb.wikimedia.org', () => {
    expect(commonsThumb('https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Two_hits.jpg/3840px-Two_hits.jpg?utm_source=x'))
      .toBe('https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Two_hits.jpg/250px-Two_hits.jpg');
  });

  it('leaves other URLs alone', () => {
    expect(commonsThumb('https://example.com/a.jpg')).toBeNull();
  });
});
