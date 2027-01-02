import type { Json } from '@/integrations/supabase/types';

export type LocationAttachment = {
  kind: 'location';
  latitude: number;
  longitude: number;
  label: string;
};

export type DonationAttachment = {
  kind: 'donation';
  donation_id: string;
  title: string;
  food_type: string | null;
  quantity: string | null;
  location: string | null;
  status: string | null;
  urgency: string | null;
};

export type ImageAttachment = {
  kind: 'image';
  data: string;
};

export type PrivateMessageAttachment = LocationAttachment | DonationAttachment | ImageAttachment;

export const MAX_PRIVATE_CHAT_IMAGE_DATA_URL_LENGTH = 800_000;

export type PrivateChatMessage = {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  is_read: boolean;
  message_scope: string;
  attachment: Json | null;
};

export type ConversationContact = {
  userId: string;
  name: string;
  detail: string;
  kind: 'NGO' | 'Orphanage' | 'Food donor';
};

export type PrivateThread = {
  partnerId: string;
  name: string;
  detail: string;
  kind: ConversationContact['kind'] | 'Community member';
  lastMessage: PrivateChatMessage;
  unreadCount: number;
};

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

export function splitMessagesByScope<T extends { message_scope: string }>(messages: T[]) {
  const community: T[] = [];
  const privateMessages: T[] = [];

  for (const message of messages) {
    if (message.message_scope === 'community') community.push(message);
    if (message.message_scope === 'private') privateMessages.push(message);
  }

  return { community, private: privateMessages };
}

export function getConversationPartnerId(message: PrivateChatMessage, userId: string): string | null {
  if (message.sender_id === userId && message.receiver_id !== userId) return message.receiver_id;
  if (message.receiver_id === userId && message.sender_id !== userId) return message.sender_id;
  return null;
}

export function buildPrivateThreads(
  messages: PrivateChatMessage[],
  userId: string,
  contacts: Map<string, ConversationContact>,
): PrivateThread[] {
  const threads = new Map<string, PrivateThread>();

  for (const message of messages) {
    if (message.message_scope !== 'private') continue;
    const partnerId = getConversationPartnerId(message, userId);
    if (!partnerId) continue;

    const contact = contacts.get(partnerId);
    const existing = threads.get(partnerId);
    const latest = !existing || Date.parse(message.created_at) > Date.parse(existing.lastMessage.created_at);
    const unreadCount = (existing?.unreadCount ?? 0) + (
      message.receiver_id === userId && !message.is_read ? 1 : 0
    );

    threads.set(partnerId, {
      partnerId,
      name: contact?.name ?? existing?.name ?? 'Community member',
      detail: contact?.detail ?? existing?.detail ?? 'Private conversation',
      kind: contact?.kind ?? existing?.kind ?? 'Community member',
      lastMessage: latest || !existing ? message : existing.lastMessage,
      unreadCount,
    });
  }

  return [...threads.values()].sort(
    (first, second) => Date.parse(second.lastMessage.created_at) - Date.parse(first.lastMessage.created_at),
  );
}

function recordValue(value: Json | null): Record<string, Json | undefined> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}

function optionalText(value: Json | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

export function parseLocationAttachment(value: Json | null): LocationAttachment | null {
  const record = recordValue(value);
  if (!record || record.kind !== 'location') return null;

  const { latitude, longitude } = record;
  if (
    typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
  ) return null;

  return {
    kind: 'location',
    latitude,
    longitude,
    label: optionalText(record.label) ?? 'Shared location',
  };
}

export function parseDonationAttachment(value: Json | null): DonationAttachment | null {
  const record = recordValue(value);
  if (!record || record.kind !== 'donation') return null;

  const donationId = optionalText(record.donation_id);
  const title = optionalText(record.title);
  if (!donationId || !title) return null;

  return {
    kind: 'donation',
    donation_id: donationId,
    title,
    food_type: optionalText(record.food_type),
    quantity: optionalText(record.quantity),
    location: optionalText(record.location),
    status: optionalText(record.status),
    urgency: optionalText(record.urgency),
  };
}

export function parseImageAttachment(value: Json | null): ImageAttachment | null {
  const record = recordValue(value);
  if (!record || record.kind !== 'image' || typeof record.data !== 'string') return null;
  if (
    record.data.length > MAX_PRIVATE_CHAT_IMAGE_DATA_URL_LENGTH ||
    !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(record.data)
  ) return null;

  return { kind: 'image', data: record.data };
}

export function privateMessagePreview(message: Pick<PrivateChatMessage, 'content' | 'attachment'>): string {
  const content = message.content.trim();
  const location = parseLocationAttachment(message.attachment);
  const donation = parseDonationAttachment(message.attachment);
  const image = parseImageAttachment(message.attachment);
  const attachment = location
    ? 'Shared a location'
    : donation
      ? `Food donation: ${donation.title}`
      : image
        ? 'Shared an image'
        : message.attachment
          ? 'Shared an attachment'
          : '';

  const displayContent = image && content === 'Shared an image' ? '' : content;
  if (displayContent && attachment) return `${displayContent} · ${attachment}`;
  return displayContent || attachment || 'Private message';
}