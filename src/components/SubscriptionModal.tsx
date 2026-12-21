import { useState, type FormEvent } from 'react';
import { Check, Copy, Crown, X } from 'lucide-react';
import type { PublicBootstrap, PublicSubscriptionStatus } from '../../shared/types.js';

interface SubscriptionModalProps {
  open: boolean;
  config: PublicBootstrap['config'];
  subscription: PublicSubscriptionStatus | null;
  onSubmit: (payload: {
    planId: string;
    senderNumber: string;
    transactionId: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onClose: () => void;
}

export function SubscriptionModal({
  open,
  config,
  subscription,
  onSubmit,
  onClose,
}: SubscriptionModalProps) {
  const plans = config.subscriptionPlans || [];
  const [selectedPlanId, setSelectedPlanId] = useState<string>(plans[0]?.id || '');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!open || !config.subscriptionEnabled) return null;

  const activePlanId = plans.some((p) => p.id === selectedPlanId) ? selectedPlanId : plans[0]?.id || '';
  const activePlan = plans.find((p) => p.id === activePlanId) || null;

  const handleCopyNumber = () => {
    if (!config.bkashNumber) return;
    navigator.clipboard
      ?.writeText(config.bkashNumber)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activePlan) return;
    setBusy(true);
    setFeedback(null);
    const res = await onSubmit({
      planId: activePlan.id,
      senderNumber: senderNumber.trim(),
      transactionId: transactionId.trim().toUpperCase(),
    });
    setBusy(false);
    if (res.ok) {
      setFeedback({ kind: 'ok', text: res.message || 'Subscription activated!' });
      setSenderNumber('');
      setTransactionId('');
    } else {
      setFeedback({ kind: 'err', text: res.error || 'Could not process payment.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-6 shadow-xl animate-zavora-enter">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] flex items-center justify-center shrink-0">
              <Crown className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                Unlimited messaging
              </h2>
              <p className="text-xs text-[#53646B] dark:text-[#8B9FA9]">
                Pay with bKash to unlock instant access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4 text-[#53646B]" />
          </button>
        </div>

        {subscription?.active && subscription.expiresAt && (
          <div className="mt-4 px-3.5 py-2.5 rounded-2xl bg-[var(--zavora-accent-soft)] text-xs text-[#0D1B21] dark:text-[#EDF3F5]">
            Active plan: <strong>{subscription.planLabel || 'Unlimited'}</strong> — expires{' '}
            {new Date(subscription.expiresAt).toLocaleString()}. Renewing adds extra days.
          </div>
        )}

        {/* Admin bKash Number & Instructions */}
        <div className="mt-4 p-4 rounded-2xl bg-[#F3F6F6] dark:bg-[#0D1419] border border-[#DEE5E7] dark:border-[#22303B] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#53646B] dark:text-[#8B9FA9]">
                bKash Number
              </p>
              <p className="font-mono-data text-base font-semibold text-[#0D1B21] dark:text-[#EDF3F5] select-all">
                {config.bkashNumber || 'Not configured yet'}
              </p>
            </div>
            {config.bkashNumber && (
              <button
                type="button"
                onClick={handleCopyNumber}
                className="h-8 px-3 rounded-full bg-white dark:bg-[#18222B] border border-[#DEE5E7] dark:border-[#22303B] text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5] inline-flex items-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--zavora-accent)]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
          </div>
          {config.bkashInstructions && (
            <p className="text-xs leading-relaxed text-[#53646B] dark:text-[#8B9FA9] whitespace-pre-wrap">
              {config.bkashInstructions}
            </p>
          )}
        </div>

        {/* Plans */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {plans.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5]">Choose a plan</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {plans.map((p) => {
                  const selected = p.id === activePlanId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlanId(p.id)}
                      className={`p-3 rounded-2xl border text-left transition-colors ${
                        selected
                          ? 'border-[var(--zavora-accent)] bg-[var(--zavora-accent-soft)]'
                          : 'border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#0D1419]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">{p.label}</p>
                      <p className="mt-0.5 text-[11px] text-[#53646B] dark:text-[#8B9FA9] font-mono-data">
                        ৳{p.priceBdt} · {p.days} {p.days === 1 ? 'day' : 'days'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5] mb-1">
              Your bKash sender number
            </label>
            <input
              type="tel"
              required
              value={senderNumber}
              onChange={(e) => setSenderNumber(e.target.value)}
              placeholder="017XXXXXXXX"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0D1419] font-mono-data text-sm text-[#0D1B21] dark:text-[#EDF3F5]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5] mb-1">
              bKash Transaction ID (TrxID)
            </label>
            <input
              type="text"
              required
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
              placeholder="e.g. BL74K92MPX"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0D1419] font-mono-data text-sm text-[#0D1B21] dark:text-[#EDF3F5] uppercase"
            />
          </div>

          {feedback && (
            <p
              className={`text-xs px-3 py-2 rounded-xl ${
                feedback.kind === 'ok'
                  ? 'bg-[var(--zavora-accent-soft)] text-[#0D1B21] dark:text-[#EDF3F5]'
                  : 'bg-[#FEF2F2] dark:bg-[#2C1618] text-[#C4322B] dark:text-[#F0716A]'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-11 px-5 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-sm font-medium text-[#0D1B21] dark:text-[#EDF3F5]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={busy || !activePlan || !config.bkashNumber}
              className="flex-1 h-11 px-5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
            >
              {busy
                ? 'Verifying...'
                : config.subscriptionAutoUnlock
                  ? `Unlock now${activePlan ? ` (৳${activePlan.priceBdt})` : ''}`
                  : `Submit payment${activePlan ? ` (৳${activePlan.priceBdt})` : ''}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
