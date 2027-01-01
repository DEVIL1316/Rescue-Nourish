import { useMemo, useState } from 'react';
import { Building2, Camera, ExternalLink, HandHeart, Image as ImageIcon, MapPin, MessageCircle, PackagePlus, PackageCheck, Search, Users, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { ConversationContact, DonationAttachment, LocationAttachment } from '@/lib/privateChat';
import { Link } from 'react-router-dom';

export type ShareableDonation = {
  id: string;
  title: string;
  food_type: string | null;
  quantity: string | null;
  location: string | null;
  status: string;
  urgency: string;
};

export function LocationMapPreview({ location }: { location: LocationAttachment }) {
  const mapsKey = import.meta.env['VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY'];
  const embedUrl = mapsKey
    ? `https://www.google.com/maps/embed/v1/view?${new URLSearchParams({
      key: mapsKey,
      center: `${location.latitude},${location.longitude}`,
      zoom: '16',
    }).toString()}`
    : null;
  const mapsLink = `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`;

  return (
    <div className="mt-2 w-full max-w-sm overflow-hidden border border-border bg-background text-foreground">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <MapPin className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{location.label}</span>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" asChild>
          <a href={mapsLink} target="_blank" rel="noreferrer" aria-label="Open location in Google Maps">
            <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
      </div>
      {embedUrl ? (
        <iframe
          title={`Map showing ${location.label}`}
          src={embedUrl}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          className="block aspect-[16/9] w-full border-0"
          allowFullScreen
        />
      ) : (
        <a href={mapsLink} target="_blank" rel="noreferrer" className="flex aspect-[16/9] items-center justify-center gap-2 bg-muted text-sm font-medium text-foreground">
          <MapPin className="h-4 w-4" /> View this location
        </a>
      )}
    </div>
  );
}

export function NewConversationDialog({
  open,
  onOpenChange,
  contacts,
  onSelect,
  loading,
  kindFilter = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contacts: ConversationContact[];
  onSelect: (contact: ConversationContact) => void;
  loading: boolean;
  kindFilter?: ConversationContact['kind'] | null;
}) {
  const [query, setQuery] = useState('');
  const kindContacts = useMemo(
    () => kindFilter ? contacts.filter(contact => contact.kind === kindFilter) : contacts,
    [contacts, kindFilter],
  );
  const filteredContacts = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return kindContacts;
    return kindContacts.filter(contact => [contact.name, contact.detail, contact.kind]
      .some(value => value.toLocaleLowerCase().includes(term)));
  }, [kindContacts, query]);
  const title = kindFilter === 'NGO'
    ? 'Choose an NGO'
    : kindFilter === 'Orphanage'
      ? 'Choose an orphanage'
      : 'Start a private conversation';
  const description = kindFilter
    ? `Choose a ${kindFilter.toLocaleLowerCase()} for a one-to-one chat.`
    : 'Choose a food donor, NGO, or orphanage for a one-to-one chat.';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search people or organizations" className="pl-9" aria-label="Search contacts" />
        </div>
        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Finding active community contacts…</p>
        ) : filteredContacts.length ? (
          <div className="divide-y divide-border border-y border-border">
            {filteredContacts.map(contact => {
              const ContactIcon = contact.kind === 'NGO' ? Building2 : contact.kind === 'Orphanage' ? HandHeart : Users;
              return (
                <Button
                  key={contact.userId}
                  type="button"
                  variant="ghost"
                  onClick={() => onSelect(contact)}
                  className="h-auto w-full justify-start gap-3 whitespace-normal px-2 py-3 text-left"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-secondary text-secondary-foreground">
                    <ContactIcon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{contact.name}</span>
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">{contact.kind}{contact.detail ? ` · ${contact.detail}` : ''}</span>
                  </span>
                  <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Button>
              );
            })}
          </div>
        ) : (
          <div className="border-y border-dashed border-border py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {kindContacts.length
                ? 'No contacts match that search.'
                : kindFilter === 'NGO'
                  ? 'No active NGOs are listed yet.'
                  : kindFilter === 'Orphanage'
                    ? 'No active orphanages are listed yet.'
                    : 'No active contacts are listed yet.'}
            </p>
            {(!kindContacts.length && (!kindFilter || kindFilter === 'NGO')) && (
              <Button asChild variant="outline" className="mt-4">
                <Link to="/ngos">Browse the NGO directory</Link>
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ChatAttachmentTray({
  disabled,
  onClose,
  onGallery,
  onCamera,
  onLocation,
  onNGO,
  onOrphanage,
  onDonation,
}: {
  disabled: boolean;
  onClose: () => void;
  onGallery: () => void;
  onCamera: () => void;
  onLocation: () => void;
  onNGO: () => void;
  onOrphanage: () => void;
  onDonation: () => void;
}) {
  const options = [
    { label: 'Gallery', icon: ImageIcon, tone: 'text-primary', onSelect: onGallery },
    { label: 'Camera', icon: Camera, tone: 'text-accent-foreground', onSelect: onCamera },
    { label: 'Location', icon: MapPin, tone: 'text-primary', onSelect: onLocation },
    { label: 'NGOs', icon: Building2, tone: 'text-secondary-foreground', onSelect: onNGO },
    { label: 'Orphanages', icon: HandHeart, tone: 'text-accent-foreground', onSelect: onOrphanage },
    { label: 'Food donation', icon: PackagePlus, tone: 'text-primary', onSelect: onDonation },
  ];

  return (
    <div id="chat-sharing-tray" role="group" aria-label="Share in this private chat" className="mt-4 border-t border-border bg-muted/20 px-2 pb-2 pt-3 sm:px-4">
      <div className="mx-auto mb-3 h-1.5 w-16 bg-muted-foreground/30" aria-hidden="true" />
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">Share in this private chat</p>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Close sharing options" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-4">
        {options.map(({ label, icon: Icon, tone, onSelect }) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={onSelect}
            className="group h-auto min-w-0 flex-col gap-2 whitespace-normal px-1 py-1 text-xs"
            aria-label={label}
            title={label}
          >
            <span className="flex h-16 w-full max-w-[112px] items-center justify-center rounded-full border border-border bg-background transition-colors group-hover:bg-secondary">
              <Icon className={`h-6 w-6 ${tone}`} aria-hidden="true" />
            </span>
            <span className="text-center leading-tight">{label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

export function DonationMessageCard({ donation }: { donation: DonationAttachment }) {
  return (
    <div className="mt-2 w-full max-w-sm border border-border bg-background text-foreground">
      <div className="flex items-start gap-3 p-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center bg-secondary text-secondary-foreground">
          <PackageCheck className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-mono uppercase text-muted-foreground">Food donation</p>
          <h3 className="mt-1 break-words font-bold">{donation.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {[donation.food_type, donation.quantity].filter(Boolean).join(' · ') || 'Details shared privately'}
          </p>
          {donation.location && <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />{donation.location}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {donation.status && <Badge variant="outline">{donation.status}</Badge>}
            {donation.urgency && <Badge variant="secondary">{donation.urgency} urgency</Badge>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LocationShareConsent({
  open,
  onOpenChange,
  onConfirm,
  busy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  busy: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share your current location?</DialogTitle>
          <DialogDescription>
            Your location will be sent only to this private conversation. Your browser will ask for location permission if needed.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Not now</Button>
          <Button type="button" onClick={onConfirm} disabled={busy}>
            <MapPin className="mr-2 h-4 w-4" />
            {busy ? 'Getting location…' : 'Share location'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DonationShareDialog({
  open,
  onOpenChange,
  donations,
  onShare,
  busy,
  loading = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  donations: ShareableDonation[];
  onShare: (donation: ShareableDonation) => void;
  busy: boolean;
  loading?: boolean;
}) {
  const [query, setQuery] = useState('');
  const filteredDonations = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return donations;
    return donations.filter(donation => [donation.title, donation.food_type, donation.quantity, donation.location]
      .some(value => value?.toLocaleLowerCase().includes(term)));
  }, [donations, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Share a food donation</DialogTitle>
          <DialogDescription>Only donations you own or received can be shared.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search food or location" className="pl-9" aria-label="Search donations" />
        </div>
        {loading ? (
          <p className="border-y border-dashed border-border py-8 text-center text-sm text-muted-foreground">Loading your donations…</p>
        ) : filteredDonations.length ? (
          <div className="divide-y divide-border border-y border-border">
            {filteredDonations.map(donation => (
              <Button
                key={donation.id}
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => onShare(donation)}
                className="h-auto w-full justify-start whitespace-normal px-2 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold">{donation.title}</span>
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    {[donation.food_type, donation.quantity, donation.location].filter(Boolean).join(' · ') || 'Donation details'}
                  </span>
                </span>
                <span className="ml-3 shrink-0 text-xs text-muted-foreground">{donation.status}</span>
              </Button>
            ))}
          </div>
        ) : (
          <p className="border-y border-dashed border-border py-8 text-center text-sm text-muted-foreground">
            {donations.length ? 'No donations match that search.' : 'You have no donations available to share.'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}