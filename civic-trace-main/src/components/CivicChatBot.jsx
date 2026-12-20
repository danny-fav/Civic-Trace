import { useEffect, useRef, useState } from 'react';
import { Bot, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { chatApi } from '../services/civicService.js';

const QUICK_PROMPTS = [
  'How do I report an issue?',
  'How can I find existing reports?',
  'Explain report statuses',
];

export function CivicChatBot() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [suggestedQuestions, setSuggestedQuestions] = useState(QUICK_PROMPTS);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: 'Hi! I can help you report an issue, find reports, or understand report statuses.',
    },
  ]);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
      window.setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open, messages]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, []);

  const sendMessage = async (text) => {
    const clean = text.trim();
    if (!clean || sending) return;

    const userMessage = { role: 'user', content: clean };
    setMessages((current) => [...current, userMessage]);
    setMessage('');
    setSending(true);

    try {
      const result = await chatApi.send(clean, [...messages, userMessage].slice(-7));
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: result.answer || 'I could not prepare a response.' },
      ]);
      setSuggestedQuestions(
        Array.isArray(result.suggested_questions) && result.suggested_questions.length
          ? result.suggested_questions.slice(0, 3)
          : QUICK_PROMPTS
      );
    } catch (error) {
      const unavailable = error.status === 503;
      setSuggestedQuestions(
        unavailable
          ? ['How do I report an issue?', 'How can I find existing reports?', 'Explain report statuses']
          : []
      );
      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          content: unavailable
            ? 'The live assistant is temporarily unavailable. Try Explore reports or Report an issue below.'
            : error.status === 429
            ? 'You have sent too many messages. Please wait a minute and try again.'
            : 'I could not reach the assistant. Please try again.',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const submitMessage = (event) => {
    event.preventDefault();
    sendMessage(message);
  };

  return (
    <div className="fixed bottom-4 right-4 z-[70] flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
      {open && (
        <section
          role="dialog"
          aria-label="CivicTrace assistant"
          className="flex h-[min(560px,calc(100vh-112px))] w-[calc(100vw-32px)] max-w-[380px] flex-col overflow-hidden rounded-2xl border border-[#DCE5EA] bg-white shadow-[0_20px_60px_rgba(16,42,67,0.22)] dark:border-[#30414D] dark:bg-[#192630]"
        >
          <header className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3 dark:border-[#30414D]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#168C83] text-white dark:bg-[#35B8A9] dark:text-[#101820]">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  CivicTrace Assistant
                </h2>
                <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                  Public reporting help
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="rounded-lg p-2 text-[#64748B] hover:bg-[#F5F7F8] dark:text-[#A6B4BF] dark:hover:bg-[#101820]"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-3 py-4" aria-live="polite">
            <div className="space-y-3">
              {messages.map((item, index) => (
                <div
                  key={`${item.role}-${index}`}
                  className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      item.role === 'user'
                        ? 'rounded-br-md bg-[#168C83] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
                        : 'rounded-bl-md bg-[#EDF3F5] text-[#263746] dark:bg-[#101820] dark:text-[#D4DEE5]'
                    }`}
                  >
                    {item.content}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md bg-[#EDF3F5] px-4 py-3 dark:bg-[#101820]" aria-label="Assistant is typing">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#64748B]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#64748B] [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#64748B] [animation-delay:240ms]" />
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            {suggestedQuestions.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#A6B4BF]">
                  Suggested questions
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestedQuestions.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="rounded-full border border-[#DCE5EA] px-3 py-2 text-xs font-medium text-[#263746] hover:border-[#168C83] hover:text-[#168C83] dark:border-[#30414D] dark:text-[#D4DEE5]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-[#E2E8F0] p-3 dark:border-[#30414D]">
            <div className="mb-2 flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/reports')}
                className="text-xs font-semibold text-[#168C83] hover:underline dark:text-[#35B8A9]"
              >
                Explore reports
              </button>
              <button
                type="button"
                onClick={() => navigate('/reports/new')}
                className="text-xs font-semibold text-[#168C83] hover:underline dark:text-[#35B8A9]"
              >
                Report an issue
              </button>
            </div>
            <form onSubmit={submitMessage} className="flex items-end gap-2">
              <label htmlFor="civic-chat-message" className="sr-only">
                Message CivicTrace Assistant
              </label>
              <textarea
                id="civic-chat-message"
                ref={inputRef}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    sendMessage(message);
                  }
                }}
                maxLength={500}
                rows={1}
                placeholder="Ask about CivicTrace..."
                className="max-h-24 min-h-10 flex-1 resize-none rounded-xl border border-[#DCE5EA] bg-[#F8FAFB] px-3 py-2.5 text-sm text-[#102A43] outline-none focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 dark:border-[#30414D] dark:bg-[#101820] dark:text-[#F2F6F8]"
              />
              <button
                type="submit"
                disabled={!message.trim() || sending}
                aria-label="Send message"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#168C83] text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#35B8A9] dark:text-[#101820]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-label={open ? 'Close CivicTrace Assistant' : 'Open CivicTrace Assistant'}
        className="group flex h-14 items-center gap-2 rounded-full bg-[#168C83] px-4 text-white shadow-[0_10px_30px_rgba(22,140,131,0.35)] transition-transform hover:-translate-y-0.5 dark:bg-[#35B8A9] dark:text-[#101820]"
      >
        {open ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <>
            <span className="relative">
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
              <Sparkles className="absolute -right-2 -top-2 h-3 w-3" aria-hidden="true" />
            </span>
            <span className="hidden text-sm font-semibold sm:inline">Ask CivicTrace</span>
          </>
        )}
      </button>
    </div>
  );
}
