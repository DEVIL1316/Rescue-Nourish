import { describe, expect, test } from 'bun:test';
import { privateMessagePreview } from './privateChat';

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
});