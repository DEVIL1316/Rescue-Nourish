import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import type { AppRole } from '@/hooks/useRole';
import { DonationLayout } from '@/components/donation/DonationLayout';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import {
  buildPrivateThreads,
  isUuid,
  MAX_PRIVATE_CHAT_IMAGE_DATA_URL_LENGTH,
  parseDonationAttachment,
  parseImageAttachment,
  parseLocationAttachment,
  privateMessagePreview,
  splitMessagesByScope,
  type ConversationContact,
  type DonationAttachment,
  type ImageAttachment,
  type LocationAttachment,
  type PrivateMessageAttachment,
  type PrivateChatMessage,
} from '@/lib/privateChat';
import { channelAllowsRole, parseChatContent, uniqueChatRows } from '@/lib/chat';
import {
  DonationMessageCard,
  DonationShareDialog,
  ChatAttachmentTray,
  LocationMapPreview,
  LocationShareConsent,
  NewConversationDialog,
  type ShareableDonation,
} from '@/components/donation/PrivateChatParts';
import {
  Building2,
  Camera,
  CircleAlert,
  HandHeart,
  MapPin,
  MessageCircle,
  Paperclip,
  PackagePlus,
  Plus,
  Radio,
  Send,
  Utensils,
  Users,
  X,
} from 'lucide-react';

type ChannelId = 'all' | 'donor-ngo' | 'donor-orphan' | 'ngo-orphan';
type Intent = 'request' | 'donate' | 'help';
type ChatMode = 'community' | 'private';

const channels: { id: ChannelId; label: string; description: string }[] = [
  { id: 'all', label: 'Community room', description: 'Everyone coordinating food support' },
  { id: 'donor-ngo', label: 'Donors & NGOs', description: 'Offers, collection and delivery' },
  { id: 'donor-orphan', label: 'Donors & orphanages', description: 'Food offers and local needs' },
  { id: 'ngo-orphan', label: 'NGOs & orphanages', description: 'Planning support together' },
];

const roleLabels: Record<AppRole, string> = {
  donor: 'Donor',
  ngo: 'NGO',
  orphanage_member: 'Orphanage',
  admin: 'Admin',
};

const intentLabels: Record<Intent, string> = { request: 'Request', donate: 'Donate', help: 'Help' };
const intentIcons = { request: MessageCircle, donate: Utensils, help: HandHeart };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'R';
}

function messageTime(createdAt: string) {
  return new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function geolocationMessage(error: unknown) {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: number }).code;
    if (code === 1) return 'Location permission was denied. Allow it in your browser settings to share your position.';
    if (code === 2) return 'Your current location could not be determined. Try again when your device has a signal.';
    if (code === 3) return 'Location lookup timed out. Try sharing again.';
  }
  return 'Could not get your location. Check your browser permission and try again.';
}

async function compressChatImage(file: File): Promise<ImageAttachment | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;

    for (const maxEdge of [1600, 1280, 960]) {
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.78, 0.66, 0.54]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length <= MAX_PRIVATE_CHAT_IMAGE_DATA_URL_LENGTH) {
          return { kind: 'image', data };
        }
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

export default function DonorChat() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [role, setRole] = useState<AppRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [activeMode, setActiveMode] = useState<ChatMode>('community');
  const [activeChannel, setActiveChannel] = useState<ChannelId>('all');
  const [activePartnerId, setActivePartnerId] = useState<string | null>(null);
  const [intent, setIntent] = useState<Intent>('help');
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<ImageAttachment | null>(null);
  const [messages, setMessages] = useState<PrivateChatMessage[]>([]);
  const [contacts, setContacts] = useState<ConversationContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [attachmentTrayOpen, setAttachmentTrayOpen] = useState(false);
  const [contactKindFilter, setContactKindFilter] = useState<ConversationContact['kind'] | null>(null);
  const [newConversationOpen, setNewConversationOpen] = useState(false);
  const [locationConsentOpen, setLocationConsentOpen] = useState(false);
  const [donationShareOpen, setDonationShareOpen] = useState(false);
  const [shareableDonations, setShareableDonations] = useState<ShareableDonation[]>([]);
  const [donationsLoading, setDonationsLoading] = useState(false);
  const endOfMessages = useRef<HTMLDivElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const visibleChannels = useMemo(
    () => role ? channels.filter(channel => channelAllowsRole(channel.id, role)) : [],
    [role],
  );
  const currentChannel = visibleChannels.find(channel => channel.id === activeChannel) ?? visibleChannels[0];
  const contactsById = useMemo(
    () => new Map(contacts.map(contact => [contact.userId, contact])),
    [contacts],
  );

  const refreshMessages = useCallback(async (showError = false) => {
    if (!user) return;
    const { data, error } = await supabase
      .from('messages')
      .select('id,sender_id,receiver_id,content,created_at,is_read,message_scope,attachment')
      .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
      .order('created_at', { ascending: true });

    if (error) {
      if (showError) toast({ title: 'Could not load conversations', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }

    const { community, private: privateMessages } = splitMessagesByScope((data ?? []) as PrivateChatMessage[]);
    setMessages(
      [...uniqueChatRows(community), ...privateMessages]
        .sort((first, second) => Date.parse(first.created_at) - Date.parse(second.created_at)),
    );
    setLoading(false);
  }, [user]);

  const refreshContacts = useCallback(async () => {
    if (!user) return;
    setContactsLoading(true);
    const [ngos, orphanages, donations] = await Promise.all([
      supabase.from('ngos').select('user_id,name,location').order('created_at', { ascending: false }).limit(200),
      supabase.from('orphanages').select('created_by,name,location').order('created_at', { ascending: false }).limit(200),
      supabase.from('donations').select('donor_id,title,food_type,quantity').eq('is_seed', false).order('created_at', { ascending: false }).limit(200),
    ]);

    const contactMap = new Map<string, ConversationContact>();
    for (const ngo of ngos.data ?? []) {
      if (!isUuid(ngo.user_id) || ngo.user_id === user.id) continue;
      contactMap.set(ngo.user_id, {
        userId: ngo.user_id,
        name: ngo.name || 'NGO',
        detail: ngo.location || 'Community organization',
        kind: 'NGO',
      });
    }
    for (const orphanage of orphanages.data ?? []) {
      if (!isUuid(orphanage.created_by) || orphanage.created_by === user.id || contactMap.has(orphanage.created_by)) continue;
      contactMap.set(orphanage.created_by, {
        userId: orphanage.created_by,
        name: orphanage.name || 'Orphanage',
        detail: orphanage.location || 'Community organization',
        kind: 'Orphanage',
      });
    }
    for (const donation of donations.data ?? []) {
      if (!isUuid(donation.donor_id) || donation.donor_id === user.id || contactMap.has(donation.donor_id)) continue;
      const detail = [donation.food_type, donation.title, donation.quantity].filter(Boolean).join(' · ');
      contactMap.set(donation.donor_id, {
        userId: donation.donor_id,
        name: 'Food donor',
        detail: detail || 'Listed food donation',
        kind: 'Food donor',
      });
    }

    setContacts([...contactMap.values()].sort((first, second) => first.name.localeCompare(second.name)));
    setContactsLoading(false);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setRoleLoading(false);
      setLoading(false);
      setContactsLoading(false);
      return;
    }

    let mounted = true;
    setRoleLoading(true);
    supabase.from('user_roles').select('role').eq('user_id', user.id).order('id').limit(1).maybeSingle()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error || !data?.role) {
          toast({ title: 'Chat role unavailable', description: 'Your account role could not be loaded.', variant: 'destructive' });
        } else {
          setRole(data.role as AppRole);
        }
        setRoleLoading(false);
      });

    void refreshMessages(true);
    void refreshContacts();
    const channel = supabase
      .channel(`chat-room-${user.id}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}`,
      }, () => { void refreshMessages(); })
      .subscribe();
    const interval = window.setInterval(() => { void refreshMessages(); }, 15000);
    const onFocus = () => { void refreshMessages(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);

    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [user, refreshMessages, refreshContacts]);

  useEffect(() => {
    const requestedPartner = searchParams.get('to');
    if (!user || !requestedPartner) return;
    if (isUuid(requestedPartner) && requestedPartner !== user.id) {
      setActiveMode('private');
      setActivePartnerId(requestedPartner);
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, user]);

  const scopedMessages = useMemo(() => splitMessagesByScope(messages), [messages]);
  const roomMessages = useMemo(() => scopedMessages.community.filter(message => {
    const parsed = parseChatContent(message.content);
    return parsed.channelId === (currentChannel?.id ?? activeChannel);
  }), [scopedMessages.community, currentChannel?.id, activeChannel]);
  const threads = useMemo(
    () => buildPrivateThreads(scopedMessages.private, user?.id ?? '', contactsById),
    [scopedMessages.private, user?.id, contactsById],
  );
  const privateMessages = useMemo(
    () => activePartnerId
      ? scopedMessages.private.filter(message =>
        (message.sender_id === user?.id && message.receiver_id === activePartnerId) ||
        (message.receiver_id === user?.id && message.sender_id === activePartnerId),
      )
      : [],
    [scopedMessages.private, activePartnerId, user?.id],
  );
  const activeThread = threads.find(thread => thread.partnerId === activePartnerId);
  const activeContact = activePartnerId ? contactsById.get(activePartnerId) : undefined;
  const activeName = activeContact?.name ?? activeThread?.name ?? 'Community member';
  const activeDetail = activeContact?.detail ?? activeThread?.detail ?? 'Private conversation';
  const unreadTotal = threads.reduce((total, thread) => total + thread.unreadCount, 0);
  const visibleMessages = activeMode === 'community' ? roomMessages : privateMessages;

  useEffect(() => {
    setPendingImage(null);
    setAttachmentTrayOpen(false);
  }, [activeMode, activePartnerId]);

  useEffect(() => {
    if (activeMode !== 'private' || !user || !activePartnerId) return;
    void supabase.rpc('mark_private_messages_read', { _partner: activePartnerId })
      .then(({ error }) => {
        if (error) {
          toast({ title: 'Could not update read status', description: error.message, variant: 'destructive' });
          return;
        }
        void refreshMessages();
      });
  }, [activeMode, activePartnerId, user, refreshMessages]);

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [visibleMessages.length, activeMode, activeChannel, activePartnerId]);

  const sendPrivate = async (
    content: string,
    attachment: PrivateMessageAttachment | null = null,
    alreadySending = false,
  ) => {
    if (!user || !activePartnerId || activePartnerId === user.id || (sending && !alreadySending)) return false;
    if (!alreadySending) setSending(true);
    const { error } = await supabase.rpc('send_private_message', {
      _receiver: activePartnerId,
      _content: content,
      _attachment: attachment,
    });
    if (error) {
      toast({ title: 'Message not sent', description: error.message, variant: 'destructive' });
      setSending(false);
      return false;
    }
    if (content.trim()) setDraft('');
    await refreshMessages();
    setSending(false);
    return true;
  };

  const submitMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (sending || processingImage || (!content && !(activeMode === 'private' && pendingImage))) return;

    if (activeMode === 'private') {
      const sent = await sendPrivate(content, pendingImage);
      if (sent && pendingImage) setPendingImage(null);
      setAttachmentTrayOpen(false);
      return;
    }
    if (!content) return;
    if (!role || !currentChannel) return;
    setSending(true);
    const { error } = await supabase.rpc('send_chat_message', {
      _content: content,
      _channel: `${currentChannel.id}|${role}|${intent}`,
    });
    setSending(false);
    if (error) {
      toast({ title: 'Message not sent', description: error.message, variant: 'destructive' });
      return;
    }
    setDraft('');
    await refreshMessages();
  };

  const shareCurrentLocation = async () => {
    if (!activePartnerId || !user || sending) return;
    if (!navigator.geolocation) {
      toast({ title: 'Location is unavailable', description: 'Your browser does not support location sharing.', variant: 'destructive' });
      setLocationConsentOpen(false);
      return;
    }

    setSending(true);
    setLocationConsentOpen(false);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 15000,
        });
      });
      const attachment: LocationAttachment = {
        kind: 'location',
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        label: 'Shared current location',
      };
      await sendPrivate('', attachment, true);
    } catch (error) {
      toast({ title: 'Could not share location', description: geolocationMessage(error), variant: 'destructive' });
      setSending(false);
    }
  };

  const openDonationPicker = async () => {
    if (!user || !activePartnerId) return;
    setAttachmentTrayOpen(false);
    setShareableDonations([]);
    setDonationsLoading(true);
    setDonationShareOpen(true);
    const { data, error } = await supabase
      .from('donations')
      .select('id,title,food_type,quantity,location,status,urgency')
      .or(`donor_id.eq.${user.id},recipient_id.eq.${user.id}`)
      .eq('is_seed', false)
      .order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load donations', description: error.message, variant: 'destructive' });
    } else {
      setShareableDonations((data ?? []) as ShareableDonation[]);
    }
    setDonationsLoading(false);
  };

  const shareDonation = async (donation: ShareableDonation) => {
    const attachment: DonationAttachment = {
      kind: 'donation',
      donation_id: donation.id,
      title: donation.title,
      food_type: donation.food_type,
      quantity: donation.quantity,
      location: donation.location,
      status: donation.status,
      urgency: donation.urgency,
    };
    if (await sendPrivate('', attachment)) setDonationShareOpen(false);
  };

  const selectImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAttachmentTrayOpen(false);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast({ title: 'Unsupported image format', description: 'Choose a JPEG, PNG, or WebP image.', variant: 'destructive' });
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast({ title: 'Image is too large', description: 'Choose an image smaller than 12 MB.', variant: 'destructive' });
      return;
    }

    setProcessingImage(true);
    try {
      const image = await compressChatImage(file);
      if (!image) {
        toast({ title: 'Could not prepare image', description: 'Choose a smaller image and try again.', variant: 'destructive' });
      } else {
        setPendingImage(image);
      }
    } catch {
      toast({ title: 'Could not prepare image', description: 'Try another JPEG, PNG, or WebP image.', variant: 'destructive' });
    } finally {
      setProcessingImage(false);
    }
  };

  const openContactPicker = (kind: 'NGO' | 'Orphanage') => {
    setContactKindFilter(kind);
    setAttachmentTrayOpen(false);
    setNewConversationOpen(true);
  };

  const openLocationConsent = () => {
    setAttachmentTrayOpen(false);
    setLocationConsentOpen(true);
  };

  const openGallery = () => {
    setAttachmentTrayOpen(false);
    galleryInput.current?.click();
  };

  const openCamera = () => {
    setAttachmentTrayOpen(false);
    cameraInput.current?.click();
  };

  const ownName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'You';

  return (
    <DonationLayout>
      <SEO title="Community Chat — Rescue & Nourish" description="Coordinate food donations and local support with donors, NGOs, and orphanages." path="/chat" />
      <section className="space-y-5">
        <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs uppercase text-muted-foreground">Rescue & Nourish / Community</p>
            <h1 className="mt-2 text-3xl font-black text-foreground sm:text-4xl">The Commons</h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">Offer food, ask for support, or coordinate one-to-one with the people involved.</p>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Radio className="h-4 w-4 text-primary" />
            <span>Saved conversations</span>
          </div>
        </header>

        <div className="grid min-h-[620px] overflow-hidden border border-border bg-card md:grid-cols-[270px_minmax(0,1fr)]">
          <aside className="border-b border-border md:border-b-0 md:border-r">
            <div className="grid grid-cols-2 gap-1 border-b border-border p-3">
              <Button type="button" size="sm" variant={activeMode === 'community' ? 'secondary' : 'ghost'} onClick={() => setActiveMode('community')}>
                <Users className="mr-2 h-4 w-4" /> Community
              </Button>
              <Button type="button" size="sm" variant={activeMode === 'private' ? 'secondary' : 'ghost'} onClick={() => setActiveMode('private')}>
                <MessageCircle className="mr-2 h-4 w-4" /> Direct
                {unreadTotal > 0 && <span className="ml-1 font-mono text-xs">{unreadTotal}</span>}
              </Button>
            </div>

            {activeMode === 'community' ? (
              <>
                <div className="flex items-center gap-2 px-4 py-4">
                  <Users className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-bold">Community rooms</h2>
                </div>
                <div className="flex gap-2 overflow-x-auto px-3 pb-3 md:block md:space-y-1 md:overflow-visible">
                  {visibleChannels.map(channel => {
                    const selected = channel.id === (currentChannel?.id ?? activeChannel);
                    return (
                      <Button
                        key={channel.id}
                        type="button"
                        variant={selected ? 'secondary' : 'ghost'}
                        className="h-auto min-w-[190px] justify-start whitespace-normal px-3 py-3 text-left md:w-full"
                        onClick={() => setActiveChannel(channel.id)}
                      >
                        <span className="block">
                          <span className="block text-sm font-semibold">{channel.label}</span>
                          <span className="mt-1 block text-xs font-normal text-muted-foreground">{channel.description}</span>
                        </span>
                      </Button>
                    );
                  })}
                </div>
                <div className="hidden border-t border-border p-4 text-xs text-muted-foreground md:block">
                  <div className="flex items-center gap-2 font-semibold text-foreground">
                    <Building2 className="h-4 w-4 text-accent" />
                    {role ? roleLabels[role] : 'Loading role'}
                  </div>
                  <p className="mt-2">Community notes are separate from private conversations.</p>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-4 py-4">
                  <div className="flex items-center gap-2">
                    <MessageCircle className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-bold">Direct messages</h2>
                  </div>
                  <Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Start a private conversation" title="Start a private conversation" onClick={() => setNewConversationOpen(true)}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <div className="max-h-72 space-y-1 overflow-y-auto px-3 pb-3 md:max-h-[420px]">
                  {threads.map(thread => (
                    <Button
                      key={thread.partnerId}
                      type="button"
                      variant={thread.partnerId === activePartnerId ? 'secondary' : 'ghost'}
                      className="h-auto w-full justify-start gap-3 whitespace-normal px-3 py-3 text-left"
                      onClick={() => { setActivePartnerId(thread.partnerId); setActiveMode('private'); }}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-muted text-xs font-bold text-foreground" aria-hidden="true">{initials(thread.name)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold">{thread.name}</span>
                          {thread.unreadCount > 0 && <Badge variant="secondary" className="shrink-0 font-mono">{thread.unreadCount}</Badge>}
                        </span>
                        <span className="mt-1 block truncate text-xs font-normal text-muted-foreground">{privateMessagePreview(thread.lastMessage)}</span>
                      </span>
                    </Button>
                  ))}
                  {contactsLoading && threads.length === 0 && <p className="px-2 py-6 text-center text-xs text-muted-foreground">Loading your conversations…</p>}
                  {!contactsLoading && threads.length === 0 && (
                    <p className="px-2 py-6 text-center text-xs text-muted-foreground">No private conversations yet.</p>
                  )}
                </div>
                <div className="border-t border-border p-3">
                  <Button type="button" variant="outline" className="w-full" onClick={() => setNewConversationOpen(true)}>
                    <Plus className="mr-2 h-4 w-4" /> New conversation
                  </Button>
                </div>
              </>
            )}
          </aside>

          <div className="flex min-h-[560px] min-w-0 flex-col">
            {activeMode === 'private' && !activePartnerId ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                <MessageCircle className="h-8 w-8 text-primary" />
                <p className="mt-4 font-semibold">Your direct conversations</p>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">Choose a conversation or start one with an NGO, orphanage, or food donor.</p>
                <Button type="button" className="mt-5" onClick={() => setNewConversationOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" /> Start a conversation
                </Button>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
                  <div className="min-w-0">
                    <h2 className="truncate font-bold">{activeMode === 'community' ? currentChannel?.label ?? 'Community room' : activeName}</h2>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {activeMode === 'community' ? currentChannel?.description ?? 'Messages from your community' : activeDetail}
                    </p>
                  </div>
                  <Badge variant="outline" className="shrink-0">
                    {activeMode === 'community' ? `${roomMessages.length} messages` : `${privateMessages.length} messages`}
                  </Badge>
                </div>

                <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite" aria-label="Conversation messages">
                  {loading || roleLoading ? (
                    <p className="py-10 text-center text-sm text-muted-foreground">Opening the conversation…</p>
                  ) : activeMode === 'community' && !role ? (
                    <div className="mx-auto flex max-w-md items-center gap-3 py-10 text-sm text-muted-foreground">
                      <CircleAlert className="h-5 w-5 shrink-0" /> Chat is unavailable until your account role is set.
                    </div>
                  ) : visibleMessages.length === 0 ? (
                    <div className="mx-auto max-w-sm py-16 text-center">
                      <MessageCircle className="mx-auto h-8 w-8 text-primary" />
                      <p className="mt-4 font-semibold">Start the conversation</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {activeMode === 'private' ? 'Messages, locations, and donation details stay in this private chat.' : 'Share a food offer, a need, or a way you can help.'}
                      </p>
                    </div>
                  ) : visibleMessages.map(message => {
                    const isPrivate = activeMode === 'private';
                    const parsed = isPrivate ? null : parseChatContent(message.content);
                    const isOwn = message.sender_id === user?.id;
                    const senderRole = parsed?.role;
                    const senderName = isOwn
                      ? ownName
                      : contactsById.get(message.sender_id)?.name ?? (senderRole ? roleLabels[senderRole] : 'Community member');
                    const messageIntent = parsed?.intent ?? null;
                    const IntentIcon = messageIntent ? intentIcons[messageIntent] : null;
                    const location = isPrivate ? parseLocationAttachment(message.attachment) : null;
                    const donation = isPrivate ? parseDonationAttachment(message.attachment) : null;
                    const image = isPrivate ? parseImageAttachment(message.attachment) : null;
                    return (
                      <article key={message.id} className={`flex gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}>
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center text-xs font-bold ${isOwn ? 'bg-secondary text-secondary-foreground' : 'bg-muted text-foreground'}`} aria-hidden="true">
                          {initials(senderName)}
                        </div>
                        <div className={`min-w-0 max-w-[min(90%,38rem)] ${isOwn ? 'text-right' : ''}`}>
                          <div className={`mb-1 flex items-center gap-2 text-xs text-muted-foreground ${isOwn ? 'justify-end' : ''}`}>
                            <span className="font-semibold text-foreground">{senderName}</span>
                            {!isPrivate && senderRole && <span>{roleLabels[senderRole]}</span>}
                            <time dateTime={message.created_at}>{messageTime(message.created_at)}</time>
                          </div>
                          <div className={`inline-block max-w-full break-words px-3 py-2 text-left text-sm ${isOwn ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
                            {messageIntent && IntentIcon && (
                              <span className={`mb-1 flex items-center gap-1 text-[11px] font-semibold ${isOwn ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                                <IntentIcon className="h-3 w-3" /> {intentLabels[messageIntent]}
                              </span>
                            )}
                            {(isPrivate ? message.content : parsed?.text) && !(image && message.content === 'Shared an image') && <p className="whitespace-pre-wrap">{isPrivate ? message.content : parsed?.text}</p>}
                            {location && <LocationMapPreview location={location} />}
                            {donation && <DonationMessageCard donation={donation} />}
                            {image && <img src={image.data} alt="Shared image" loading="lazy" className="mt-2 block max-h-80 max-w-full object-contain" />}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                  <div ref={endOfMessages} />
                </div>

                <form onSubmit={submitMessage} className="border-t border-border p-3 sm:p-4">
                  {activeMode === 'community' && (
                    <div className="mb-3 flex items-center gap-1 overflow-x-auto" aria-label="Message type">
                      {(['request', 'donate', 'help'] as Intent[]).map(value => {
                        const Icon = intentIcons[value];
                        return (
                          <Button key={value} type="button" size="sm" variant={intent === value ? 'secondary' : 'ghost'} onClick={() => setIntent(value)}>
                            <Icon className="mr-1.5 h-4 w-4" /> {intentLabels[value]}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                  {activeMode === 'private' && pendingImage && (
                    <div className="mb-3 flex items-center gap-3 border border-border bg-muted/40 p-2">
                      <img src={pendingImage.data} alt="Selected image preview" className="h-16 w-16 shrink-0 object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">Photo ready to send</p>
                        <p className="text-xs text-muted-foreground">Compressed for this private conversation</p>
                      </div>
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove selected image" onClick={() => setPendingImage(null)}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    {activeMode === 'private' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Open sharing options"
                        aria-expanded={attachmentTrayOpen}
                        aria-controls="chat-sharing-tray"
                        title="Open sharing options"
                        disabled={sending || processingImage || !activePartnerId}
                        onClick={() => setAttachmentTrayOpen(value => !value)}
                      >
                        <Paperclip className="h-4 w-4" />
                      </Button>
                    )}
                    <Textarea
                      value={draft}
                      onChange={event => setDraft(event.target.value.slice(0, 1000))}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                      placeholder={activeMode === 'private' ? 'Write a private message…' : 'Write a message to the room…'}
                      aria-label={activeMode === 'private' ? 'Write a private message' : 'Write a message'}
                      maxLength={1000}
                      rows={2}
                      disabled={(activeMode === 'community' && !role) || (activeMode === 'private' && !activePartnerId) || sending || processingImage}
                      className="min-h-[52px] min-w-0 flex-1 resize-none"
                    />
                    {activeMode === 'private' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Take a photo"
                        title="Take a photo"
                        disabled={sending || processingImage || !activePartnerId}
                        onClick={openCamera}
                      >
                        <Camera className="h-4 w-4" />
                      </Button>
                    )}
                    <Button type="submit" size="icon" aria-label="Send message" disabled={(!draft.trim() && !pendingImage) || sending || processingImage || (activeMode === 'community' && !role) || (activeMode === 'private' && !activePartnerId)}>
                      <Send className="h-4 w-4" />
                    </Button>
                  </div>
                  {activeMode === 'private' && attachmentTrayOpen && (
                    <ChatAttachmentTray
                      disabled={sending || processingImage || !activePartnerId}
                      onClose={() => setAttachmentTrayOpen(false)}
                      onGallery={openGallery}
                      onCamera={openCamera}
                      onLocation={openLocationConsent}
                      onNGO={() => openContactPicker('NGO')}
                      onOrphanage={() => openContactPicker('Orphanage')}
                      onDonation={() => void openDonationPicker()}
                    />
                  )}
                  <input ref={galleryInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Choose an image from gallery" onChange={selectImage} />
                  <input ref={cameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" aria-label="Take a photo" onChange={selectImage} />
                  <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
                    <span>{processingImage ? 'Preparing photo…' : 'Enter to send · Shift+Enter for a new line'}</span>
                    <span>{draft.length}/1000</span>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </section>

      <NewConversationDialog
        open={newConversationOpen}
        contacts={contacts}
        loading={contactsLoading}
        kindFilter={contactKindFilter}
        onOpenChange={open => {
          setNewConversationOpen(open);
          if (!open) setContactKindFilter(null);
        }}
        onSelect={contact => {
          setActivePartnerId(contact.userId);
          setActiveMode('private');
          setNewConversationOpen(false);
          setContactKindFilter(null);
        }}
      />
      <LocationShareConsent
        open={locationConsentOpen}
        onOpenChange={setLocationConsentOpen}
        onConfirm={() => void shareCurrentLocation()}
        busy={sending}
      />
      <DonationShareDialog
        open={donationShareOpen}
        onOpenChange={setDonationShareOpen}
        donations={shareableDonations}
        onShare={donation => void shareDonation(donation)}
        busy={sending}
        loading={donationsLoading}
      />
    </DonationLayout>
  );
}