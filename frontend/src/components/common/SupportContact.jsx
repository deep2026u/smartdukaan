import { useEffect, useState } from 'react';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import { supportApi } from '../../services/api';
import { tr } from '../../utils/i18n';

// Used until the super admin saves a support phone in Platform Settings
const FALLBACK_PHONE = String(import.meta.env.VITE_SUPPORT_WHATSAPP || '').replace(/\D/g, '');

/** WhatsApp needs the country code; a plain 10-digit number is Indian. */
const whatsAppNumber = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
};

/** How to reach SmartDukaan. Shows nothing until the super admin has set a phone or email. */
export default function SupportContact({ shop }) {
  const [contact, setContact] = useState({ phone: FALLBACK_PHONE, email: '' });

  useEffect(() => {
    supportApi
      .contact()
      .then(({ data }) => setContact({ phone: data.phone || FALLBACK_PHONE, email: data.email || '' }))
      .catch(() => {});
  }, []);

  const number = whatsAppNumber(contact.phone);
  if (!number && !contact.email) return null;
  const hello = `Hi SmartDukaan Support, need help${shop?.name ? ` with ${shop.name} (${shop.businessId})` : ''}`;
  const link =
    'flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300';
  return (
    <div className="flex flex-wrap gap-2">
      {number && (
        <>
          <a href={`https://wa.me/${number}?text=${encodeURIComponent(hello)}`} target="_blank" rel="noreferrer" className={link}>
            <MessageCircle className="h-4 w-4" />
            {tr('Ask us on WhatsApp')}
          </a>
          <a href={`tel:+${number}`} className={link}>
            <Phone className="h-4 w-4" />
            {tr('Call us')}
          </a>
        </>
      )}
      {contact.email && (
        <a href={`mailto:${contact.email}`} className={link}>
          <Mail className="h-4 w-4" />
          {tr('Email us')}
        </a>
      )}
    </div>
  );
}
