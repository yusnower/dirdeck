import { describe, expect, it } from 'vitest';
import { IMAGE_EXTENSIONS, imageDataUri, isImagePath, pathExtension } from '@/lib/images';

describe('pathExtension', () => {
  it('returns the lower-cased extension', () => {
    expect(pathExtension('/a/b/main.PNG')).toBe('png');
    expect(pathExtension('C:\\a\\b\\photo.jpeg')).toBe('jpeg');
  });

  it('returns an empty string when there is no extension', () => {
    expect(pathExtension('/a/b/Makefile')).toBe('');
    expect(pathExtension('/a/b/.gitignore')).toBe('');
    expect(pathExtension('/a/b/archive.')).toBe('');
  });
});

describe('isImagePath', () => {
  it('recognises the common image formats', () => {
    for (const extension of IMAGE_EXTENSIONS) {
      expect(isImagePath(`/a/b/picture.${extension}`)).toBe(true);
    }
  });

  it('is case insensitive', () => {
    expect(isImagePath('/a/b/PICTURE.PNG')).toBe(true);
    expect(isImagePath('/a/b/PHOTO.JPEG')).toBe(true);
  });

  it('rejects everything that is not an image', () => {
    expect(isImagePath('/a/b/main.ts')).toBe(false);
    expect(isImagePath('/a/b/notes.txt')).toBe(false);
    expect(isImagePath('/a/b/Makefile')).toBe(false);
    expect(isImagePath('/a/b/')).toBe(false);
  });

  it('does not treat a double extension as an image', () => {
    // "picture.png.txt" is a text file whose name ends in .txt.
    expect(isImagePath('/a/b/picture.png.txt')).toBe(false);
  });
});

describe('imageDataUri', () => {
  it('builds a base64 data URI', () => {
    expect(imageDataUri('image/png', 'AAAA')).toBe('data:image/png;base64,AAAA');
  });
});
