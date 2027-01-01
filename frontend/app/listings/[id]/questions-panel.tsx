'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { SignInButton, useAuth, useUser } from '../../../lib/auth';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

interface InquirySummary {
  id: string;
}

interface GetResponse {
  inquiry: InquirySummary | null;
  sellerInbox?: { open: number; unread: number };
}

/**
 * "Ask the Seller a question" — the private listing-side entry point.
 *
 * The listing presents two separate disclosure cards: this one first, then
 * "FAQ about item" (components/listing-faq.tsx). The raw conversation is never
 * rendered here. A buyer without a thread writes the first question here and
 * is then taken to Messages; an existing thread gets a link to Messages. The
 * seller answers from Messages, where replies can include photos or video.
 *
 * A first question the public FAQ already answers comes back from the send
 * endpoint as `answeredFromFaq` (no thread is created) — the panel shows that
 * answer with a "See the full answer" anchor and an "Ask the Seller anyway"
 * override. Only after the seller actually replies does the backend distil and
 * publish a cleaned-up question/answer pair in the FAQ card.
 */
export function QuestionsPanel({
  listingId,
  sellerId,
}: {
  listingId: string;
  sellerId: string;
}) {
  const t = useTranslations('ListingDetail');
  const { isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const router = useRouter();
  const isOwner = isSignedIn && user?.id === sellerId;

  const [thread, setThread] = useState<InquirySummary | null>(null);
  const [sellerInbox, setSellerInbox] = useState<{
    open: number;
    unread: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Set when the backend answered a send from the public FAQ instead of
  // creating a thread/message. `content` is kept so "Ask the Seller anyway"
  // can force it through after the draft is cleared.
  const [faqMatch, setFaqMatch] = useState<{
    id: string;
    question: string;
    answer: string;
    content: string;
  } | null>(null);

  const load = useCallback(async (): Promise<GetResponse | null> => {
    if (!isSignedIn) return null;
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/listings/${listingId}/inquiry`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        cache: 'no-store',
      });
      if (!res.ok) {
        // A signed-out race or a transient failure must not erase an already
        // rendered thread.
        setFailed(true);
        return null;
      }
      setFailed(false);
      const data = (await res.json()) as GetResponse;
      setThread(data.inquiry ?? null);
      setSellerInbox(data.sellerInbox ?? null);
      return data;
    } catch {
      setFailed(true);
      return null;
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn, listingId]);

  useEffect(() => {
    void load();
  }, [load]);

  const goToMessages = (inquiryId: string) => {
    router.push(
      `/messages?inquiry=${encodeURIComponent(inquiryId)}#inquiries`,
    );
  };

  const sendMessage = async (content: string, force: boolean) => {
    if (!content || sending) return;
    setSending(true);
    setToast(null);
    try {
      const token = await getToken();
      const res = await fetch(
        `${API_URL}/listings/${listingId}/inquiry/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          // `force` bypasses the public-FAQ matcher on the backend: the buyer
          // has read the published answer and still wants to ask privately.
          body: JSON.stringify(force ? { content, force: true } : { content }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        answeredFromFaq?: boolean;
        faq?: { id: string; question: string; answer: string };
        inquiryId?: string;
      };
      if (!res.ok) {
        setToast({
          tone: 'err',
          text: data.message ?? t('questions.sendError'),
        });
        return;
      }
      setDraft('');
      // Answered from the public FAQ — no thread or message was created. Show
      // the seller's existing answer rather than a generic success toast.
      if (data.answeredFromFaq === true && data.faq) {
        setFaqMatch({ ...data.faq, content });
        return;
      }
      setFaqMatch(null);
      if (data.inquiryId) {
        goToMessages(data.inquiryId);
        return;
      }
      // Compatibility with an older backend that did not echo the thread id:
      // look the thread up after sending, then hand the buyer to Messages.
      const fresh = await load();
      if (fresh?.inquiry?.id) {
        goToMessages(fresh.inquiry.id);
        return;
      }
      setToast({
        tone: 'ok',
        text: t('questions.sentToast'),
      });
    } catch {
      setToast({ tone: 'err', text: t('questions.networkError') });
    } finally {
      setSending(false);
    }
  };

  const onSend = async () => {
    const content = draft.trim();
    if (!content || sending) return;
    await sendMessage(content, false);
  };

  // Same question, forced past the FAQ matcher. Keeps the private channel
  // available even when the public answer exists.
  const onAskAnyway = async () => {
    if (!faqMatch || sending) return;
    await sendMessage(faqMatch.content, true);
  };

  return (
    <section
      id="ask-seller"
      aria-labelledby="ask-seller-heading"
      className="ld-card text-sm"
    >
      <details className="group">
        <summary className="ld-summary">
          <span className="min-w-0">
            <h2 id="ask-seller-heading" className="ld-disclosure-title">
              {isOwner
                ? t('questions.buyerQuestions')
                : t('questions.askTitle')}
            </h2>
            <span className="ld-disclosure-caption">
              {isOwner
                ? t('questions.buyerConversationsCaption')
                : t('questions.privateCaption')}
            </span>
          </span>
          <svg
            aria-hidden
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            style={{ color: 'var(--text-secondary)' }}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>

        <div className="ld-disclosure-body">
          <div className="text-sm">
            {isOwner ? (
              <div className="text-xs" style={{ lineHeight: 1.6 }}>
                {loading ? (
                  <p style={{ color: 'var(--text-tertiary)' }}>
                    {t('questions.loading')}
                  </p>
                ) : sellerInbox && sellerInbox.open > 0 ? (
                  <>
                    <p style={{ color: 'var(--warning)', fontWeight: 600 }}>
                      {t('questions.buyerConversations', {
                        count: sellerInbox.open,
                      })}
                      {sellerInbox.unread > 0
                        ? ` ${t('questions.unreadSuffix', {
                            count: sellerInbox.unread,
                          })}`
                        : ''}
                    </p>
                    <Link
                      href="/messages#inquiries"
                      className="inline-block mt-2 px-3 py-1.5 rounded-[4px]"
                      style={{
                        background: 'var(--action-primary-bg)',
                        color: '#fff',
                        fontWeight: 500,
                        textDecoration: 'none',
                      }}
                    >
                      {t('questions.replyFromMessages')}
                    </Link>
                    <p
                      className="mt-2"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {t('questions.replyMediaNote')}
                    </p>
                  </>
                ) : (
                  <p style={{ color: 'var(--text-tertiary)' }}>
                    {t('questions.noBuyerMessagesPrefix')}{' '}
                    <Link href="/messages" style={{ color: 'var(--red)' }}>
                      {t('questions.messagesLink')}
                    </Link>
                    .
                  </p>
                )}
              </div>
            ) : !isSignedIn ? (
              <div>
                <p
                  className="text-xs mb-3"
                  style={{ color: 'var(--text-tertiary)', lineHeight: 1.6 }}
                >
                  {t('questions.guestPrompt')}
                </p>
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="text-xs px-3 py-1.5 rounded-[4px]"
                    style={{
                      background: 'var(--action-primary-bg)',
                      color: '#fff',
                      fontWeight: 500,
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {t('questions.signInToAsk')}
                  </button>
                </SignInButton>
              </div>
            ) : (
              <>
                {failed && (
                  <p
                    className="text-xs mb-2"
                    style={{ color: 'var(--red)' }}
                  >
                    {t('questions.checkFailed')}
                  </p>
                )}

                {loading ? (
                  <p
                    className="text-xs"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    {t('questions.loading')}
                  </p>
                ) : thread ? (
                  <div>
                    <p
                      className="text-xs mb-2"
                      style={{
                        color: 'var(--text-secondary)',
                        lineHeight: 1.6,
                      }}
                    >
                      {t('questions.existingConversation')}
                    </p>
                    <Link
                      href={`/messages?inquiry=${encodeURIComponent(thread.id)}#inquiries`}
                      className="inline-block px-3 py-1.5 rounded-[4px] text-xs"
                      style={{
                        background: 'var(--action-primary-bg)',
                        color: '#fff',
                        fontWeight: 500,
                        textDecoration: 'none',
                      }}
                    >
                      {t('questions.openConversation')}
                    </Link>
                    <p
                      className="mt-2 text-[11px]"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {t('questions.fullConversationNote')}
                    </p>
                  </div>
                ) : (
                  <>
                    <p
                      className="text-xs mb-3"
                      style={{
                        color: 'var(--text-tertiary)',
                        lineHeight: 1.6,
                      }}
                    >
                      {t('questions.askPrompt')}
                    </p>

                    {/* The backend answered a first send from the public FAQ
                        instead of opening a thread. The answer is real and from
                        THIS seller, so show it before the buyer retypes
                        anything; "Ask the Seller anyway" then re-sends the same
                        text with force: true. */}
                    {faqMatch && (
                      <div
                        className="rounded-[6px] px-3 py-2 mb-3"
                        style={{
                          background: 'var(--bg-inset)',
                          border: '0.5px solid var(--border)',
                        }}
                      >
                        <p
                          className="text-xs"
                          style={{
                            color: 'var(--text-primary)',
                            fontWeight: 600,
                          }}
                        >
                          {t('questions.answeredInFaq')}
                        </p>
                        <p
                          className="text-xs mt-1 whitespace-pre-wrap"
                          style={{
                            color: 'var(--text-secondary)',
                            lineHeight: 1.6,
                          }}
                        >
                          {faqMatch.answer}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-2">
                          <a
                            href={`#faq-${faqMatch.id}`}
                            className="text-[11px]"
                            style={{
                              color: 'var(--red)',
                              textDecoration: 'underline',
                            }}
                          >
                            {t('questions.seeFullAnswer')}
                          </a>
                          <button
                            type="button"
                            onClick={onAskAnyway}
                            disabled={sending}
                            className="text-[11px] px-2 py-1 rounded-[4px]"
                            style={{
                              background: 'transparent',
                              border: '1px solid var(--border-visible)',
                              color: 'var(--text-secondary)',
                              cursor: sending ? 'not-allowed' : 'pointer',
                              opacity: sending ? 0.5 : 1,
                            }}
                          >
                            {t('questions.askAnyway')}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* A buyer without a thread starts it here; after this one
                        question is sent they are taken to Messages, where the
                        conversation (and the seller's reply) lives. */}
                    <textarea
                      rows={2}
                      maxLength={2000}
                      placeholder={t('questions.placeholder')}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      className="w-full rounded-[6px] px-3 py-2 text-sm resize-y"
                      style={{
                        background: 'var(--field-bg)',
                        border: '0.5px solid var(--border)',
                        color: 'var(--text-primary)',
                        outline: 'none',
                        fontFamily: 'inherit',
                      }}
                    />
                    <div className="flex items-center justify-between mt-2">
                      <span
                        className="text-[11px]"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {draft.length}
                        {t('questions.counterSuffix')}
                      </span>
                      <button
                        type="button"
                        onClick={onSend}
                        disabled={sending || draft.trim().length === 0}
                        className="text-xs px-3 py-1.5 rounded-[4px]"
                        style={{
                          background: 'var(--action-primary-bg)',
                          color: '#fff',
                          fontWeight: 500,
                          opacity:
                            sending || draft.trim().length === 0 ? 0.5 : 1,
                          cursor:
                            sending || draft.trim().length === 0
                              ? 'not-allowed'
                              : 'pointer',
                          border: 'none',
                        }}
                      >
                        {sending
                          ? t('questions.sending')
                          : t('questions.sendQuestion')}
                      </button>
                    </div>
                    {toast && (
                      <p
                        className="text-xs mt-2"
                        style={{
                          color:
                            toast.tone === 'err'
                              ? 'var(--red)'
                              : 'var(--success)',
                        }}
                      >
                        {toast.text}
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </details>
    </section>
  );
}
