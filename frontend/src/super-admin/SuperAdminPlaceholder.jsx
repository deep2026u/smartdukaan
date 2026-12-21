export default function SuperAdminPlaceholder({ title, phase }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-extrabold text-[#172B3A] dark:text-white">{title}</h2>
      <p className="mt-1 text-xs text-slate-500">Scheduled for {phase}.</p>
    </div>
  );
}
