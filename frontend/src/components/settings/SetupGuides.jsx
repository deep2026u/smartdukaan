import { useState } from 'react';
import { Printer } from 'lucide-react';
import InvoiceModal from '../pos/InvoiceModal';
import { tr } from '../../utils/i18n';

const PRINTERS = [
  {
    id: 'computer',
    label: 'Shop computer',
    buy: 'Buy: 80mm thermal receipt printer with USB. It is fast and needs no ink, only thermal paper rolls.',
    steps: [
      'Connect the printer to the computer with its USB cable, put in the paper roll and switch it on.',
      'Install the driver that came with the printer, from its CD or the maker\'s website.',
      'In Windows, open Settings, Bluetooth & devices, Printers & scanners, and make this printer the default.',
      'Above, choose the paper size written on the printer: 80mm or 58mm. Then tap Save.',
      'Tap Print a test bill. In the print window choose this printer, set Margins to None and turn off Headers and footers.',
    ],
  },
  {
    id: 'phone',
    label: 'Android phone',
    buy: 'Buy: a thermal receipt printer with Bluetooth or WiFi. Before paying, ask the seller to print from the Print button of a phone like yours.',
    steps: [
      'Charge the printer, put in the paper roll and switch it on.',
      'Bluetooth: open the phone\'s Bluetooth settings and pair the printer. WiFi: connect it to the same WiFi as the phone.',
      'Install the print service app that the printer\'s maker recommends, and turn it on in the phone\'s Settings under Printing.',
      'Above, choose the paper size of the printer and tap Save.',
      'In the SmartDukaan app, open a bill, tap Print and choose this printer.',
    ],
  },
  {
    id: 'ordinary',
    label: 'Ordinary printer',
    buy: 'An A4 ink or laser printer also works, but it uses a full sheet for each bill. You can also skip printing and send bills on WhatsApp.',
    steps: [
      'Install the printer on the computer as usual.',
      'Tap Print a test bill and choose the printer in the print window.',
    ],
  },
];

const UPI_STEPS = [
  'Open the UPI app that receives your shop\'s money: PhonePe, Google Pay, Paytm or BHIM.',
  'Tap your photo or profile. Your UPI ID is there. It looks like name@bank or 9876543210@upi.',
  'Type it exactly in the UPI ID box on this page and tap Save.',
  'Scan the QR on this page with another phone. Check that your own name shows, then pay ₹1 and see that it arrives.',
];

const BILL_STEPS = [
  'On the bill, choose UPI QR. The QR already has the bill amount.',
  'The customer scans it and pays with any UPI app.',
  'Look in your UPI app, or listen to the soundbox, to be sure the money came. A photo on the customer\'s phone is not proof.',
  'The owner or cashier then taps "Tap here after the money has come" and finishes the bill.',
];

const AUTO_STEPS = [
  'On the bill, choose UPI QR. The QR already has the bill amount.',
  'The customer scans it and pays with any UPI app.',
  'Razorpay tells SmartDukaan that the money came. The bill finishes by itself and the receipt opens.',
  'If the internet or Razorpay does not work, your own UPI QR shows and a person must check the money.',
];

const CARD = 'rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';

function Steps({ items }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700 dark:text-slate-200">
      {items.map((step) => (
        <li key={step}>{tr(step)}</li>
      ))}
    </ol>
  );
}

function sampleBill() {
  return {
    invoiceNumber: 'TEST',
    createdAt: new Date().toISOString(),
    status: 'completed',
    items: [
      { name: 'Tata Salt 1kg', nameHi: 'टाटा नमक 1 किलो', unit: 'packet', qty: 1, mrp: 30, sellingPrice: 28, lineTotal: 28 },
      { name: 'Sugar', nameHi: 'चीनी', unit: 'kg', isLoose: true, weightGrams: 500, sellingPrice: 44, lineTotal: 22 },
    ],
    subtotal: 50,
    grandTotal: 50,
    payment: { mode: 'cash', cashAmount: 50 },
  };
}

/** Which printer to buy and how to connect it, with a test bill. `shop` may have changes that are not saved yet. */
export function PrinterGuide({ shop }) {
  const [chosen, setChosen] = useState('computer');
  const [testBill, setTestBill] = useState(null);
  const printer = PRINTERS.find((p) => p.id === chosen);

  return (
    <section className={`${CARD} space-y-4`}>
      <h2 className="text-sm font-bold text-slate-900 dark:text-white">{tr('Which printer should I use?')}</h2>
      <div className="flex flex-wrap gap-2">
        {PRINTERS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={chosen === p.id}
            onClick={() => setChosen(p.id)}
            className={`rounded-xl border px-4 py-2.5 text-xs font-bold transition ${
              chosen === p.id
                ? 'border-teal-600 bg-teal-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {tr(p.label)}
          </button>
        ))}
      </div>
      <p className="rounded-2xl bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900 dark:bg-teal-950/40 dark:text-teal-100">
        {tr(printer.buy)}
      </p>
      <Steps items={printer.steps} />
      {chosen !== 'phone' && (
        <button
          type="button"
          onClick={() => setTestBill(sampleBill())}
          className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900"
        >
          <Printer className="h-4 w-4" />
          {tr('Print a test bill')}
        </button>
      )}
      {testBill && <InvoiceModal bill={testBill} shop={shop} onClose={() => setTestBill(null)} />}
    </section>
  );
}

/** Where to find the UPI ID, and how a payment is confirmed on a bill. */
export function UpiGuide({ automatic }) {
  return (
    <section className={`${CARD} grid gap-5 md:grid-cols-2`}>
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">{tr('How to set your payment QR')}</h2>
        <Steps items={UPI_STEPS} />
      </div>
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">{tr('How a UPI payment is confirmed')}</h2>
        <Steps items={automatic ? AUTO_STEPS : BILL_STEPS} />
      </div>
      <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 md:col-span-2 dark:bg-amber-950/40 dark:text-amber-200">
        {automatic
          ? tr('A payment to your own UPI ID or QR stand is not seen by Razorpay. Only the QR on the bill confirms by itself.')
          : tr('SmartDukaan cannot see your bank account, so a person must always check that the money came.')}
      </p>
    </section>
  );
}
