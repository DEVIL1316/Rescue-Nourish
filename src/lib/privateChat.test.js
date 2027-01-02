import { describe, expect, test } from 'bun:test';
import { MAX_PRIVATE_CHAT_IMAGE_DATA_URL_LENGTH, parseImageAttachment, privateMessagePreview } from './privateChat';

describe('private chat previews', () => {
  test('shows a location label when the latest message only contains a location', () => {
    expect(privateMessagePreview({
      content: '',
      attachment: {
        kind: 'location',
        latitude: 12.9716,
        longitude: 77.5946,
        label: 'Shared current location',
      },
    })).toBe('Shared a location');
  });

  test('shows the donation title when the latest message only contains a donation', () => {
    expect(privateMessagePreview({
      content: '',
      attachment: {
        kind: 'donation',
        donation_id: 'donation-1',
        title: 'Fresh meals',
        food_type: 'Cooked Meals',
        quantity: '20 meals',
        location: 'Koramangala',
        status: 'available',
        urgency: 'high',
      },
    })).toBe('Food donation: Fresh meals');
  });

  test('accepts supported compressed image attachments', () => {
    expect(parseImageAttachment({ kind: 'image', data: 'data:image/jpeg;base64,aGVsbG8=' }))
      .toEqual({ kind: 'image', data: 'data:image/jpeg;base64,aGVsbG8=' });
  });

  test('rejects unsupported image formats and oversized data URLs', () => {
    expect(parseImageAttachment({ kind: 'image', data: 'data:image/svg+xml;base64,PHN2Zz4=' })).toBeNull();
    expect(parseImageAttachment({
      kind: 'image',
      data: `data:image/jpeg;base64,${'A'.repeat(MAX_PRIVATE_CHAT_IMAGE_DATA_URL_LENGTH)}`,
    })).toBeNull();
  });

  test('shows a clear conversation preview for an image-only message', () => {
    expect(privateMessagePreview({
      content: 'Shared an image',
      attachment: { kind: 'image', data: 'data:image/jpeg;base64,aGVsbG8=' },
    })).toBe('Shared an image');
  });

  test('keeps an image caption in the conversation preview', () => {
    expect(privateMessagePreview({
      content: 'Fresh vegetables for this evening',
      attachment: { kind: 'image', data: 'data:image/jpeg;base64,aGVsbG8=' },
    })).toBe('Fresh vegetables for this evening · Shared an image');
  });
});