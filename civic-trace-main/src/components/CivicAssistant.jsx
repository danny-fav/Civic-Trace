import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  MessageCircle,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext.jsx';
import { USER_ROLES } from '../utils/civicConstants.js';
import {
  ASSISTANT_NAME,
  SUPPORT_EMAIL,
  answerQuestion,
  getQuickPrompts,
  getWelcomeMessage,
  normalizePath,
  resolveRole,
} from '../utils/assistantKnowledge.js';

let messageSequence = 0;

function nextMessageId(sender) {
  messageSequence += 1;
  return `${sender}-${messageSequence}`;
}

function createWelcomeMessage(role, currentUser, pathname) {
  const welcome = getWelcomeMessage({ role, currentUser, pathname });
  return {
    id: nextMessageId('assistant'),
    sender: 'assistant',
    text: welcome.text,
    actions: welcome.actions,
  };
}

/**
 * Floating, site-grounded assistant available on every route.
 *
 * It is mounted once inside BrowserRouter (see App.jsx), so the conversation
 * survives navigation. Answers are produced deterministically by
 * utils/assistantKnowledge.js from CivicTrace pages and constants only, and
 * action buttons navigate with React Router. No backend or AI key is required.
 */
export function CivicAssistant() {
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, isAuthenticated } = useAppState();

  const role = isAuthenticated && currentUser ? resolveRole(currentUser) : USER_ROLES.GUEST;
  const pathname = normalizePath(location.pathname);

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const previousRoleRef = useRef(role);

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState(() => [
    createWelcomeMessage(role, currentUser, pathname),
  ]);
  const [input, setInput] = useState('');

  const launcherRef = useRef(null);
  const inputRef = useRef(null);
  const messagesRef = useRef(null);

  // Reset the conversation if the signed-in role changes (login, logout, or
  // role change) so suggestions never reflect a stale role.
  useEffect(() => {
    if (previousRoleRef.current === role) return;
    previousRoleRef.current = role;
    setMessages([createWelcomeMessage(role, currentUserRef.current, pathnameRef.current)]);
  }, [role]);

  // Scroll the conversation to the newest message whenever it changes.
  // On the first open with only the welcome message, keep the top visible.
  useEffect(() => {
    if (!isOpen) return;
    const container = messagesRef.current;
    if (container && messages.length > 1) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, isOpen]);

  // Focus the message box on open and close the panel with Escape.
  useEffect(() => {
    if (!isOpen) return undefined;
    inputRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        launcherRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const quickPrompts = getQuickPrompts({ role, pathname, limit: 4 });

  const handleSend = (rawText) => {
    const question = String(rawText || '').trim();
    if (!question) return;
    const response = answerQuestion(question, { role, currentUser, pathname });
    setMessages((prev) => [
      ...prev,
      {
        id: nextMessageId('user'),
        sender: 'user',
        text: question,
      },
      {
        id: nextMessageId('assistant'),
        sender: 'assistant',
        text: response.text,
        actions: response.actions,
        intent: response.intent,
      },
    ]);
    setInput('');
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    handleSend(input);
  };

  const handleInputKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend(input);
    }
  };

  const handleRestart = () => {
    setMessages([createWelcomeMessage(role, currentUser, pathname)]);
    setInput('');
    inputRef.current?.focus();
  };

  const handleClose = () => {
    setIsOpen(false);
    launcherRef.current?.focus();
  };

  const handleAction = (action) => {
    if (!action?.to) return;
    const hashIndex = action.to.indexOf('#');
    const hash = hashIndex >= 0 ? action.to.slice(hashIndex + 1) : '';
    navigate(action.to);
    setIsOpen(false);
    if (hash) {
      window.setTimeout(() => {
        const target = document.getElementById(hash);
        if (target) target.scrollIntoView({ block: 'start' });
      }, 80);
    }
  };

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end gap-3 pointer-events-none">
      {isOpen && (
      <section
        id="civic-assistant-panel"
        role="dialog"
        aria-labelledby="civic-assistant-title"
        className="pointer-events-auto w-[min(380px,calc(100vw-2rem))] h-[min(600px,calc(100dvh-7.5rem))] min-h-[320px] flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] shadow-2xl"
      >
        <header className="shrink-0 bg-[#102A43] dark:bg-[#101820] text-white px-4 py-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-full bg-[#168C83] dark:bg-[#35B8A9] text-white dark:text-[#101820] flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="civic-assistant-title"
                className="text-sm font-semibold leading-tight truncate"
              >
                {ASSISTANT_NAME}
              </h2>
              <p className="text-[11px] text-slate-300 dark:text-[#A6B4BF] leading-tight">
                Site guide - answers from CivicTrace pages
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleRestart}
              aria-label="Restart conversation"
              title="Restart conversation"
              className="p-2 rounded-md text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label={`Close ${ASSISTANT_NAME}`}
              title="Close assistant"
              className="p-2 rounded-md text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div
          ref={messagesRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
          aria-label={`Conversation with ${ASSISTANT_NAME}`}
          className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3 bg-[#F5F7F8] dark:bg-[#101820]"
        >
          {messages.map((message) => {
            const isUser = message.sender === 'user';
            return (
              <div
                key={message.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`flex flex-col gap-2 max-w-[88%] ${
                    isUser ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={
                      isUser
                        ? 'rounded-2xl rounded-br-md px-3 py-2 text-sm leading-relaxed whitespace-pre-line break-words bg-[#168C83] dark:bg-[#35B8A9] text-white dark:text-[#101820]'
                        : 'rounded-2xl rounded-bl-md px-3 py-2 text-sm leading-relaxed whitespace-pre-line break-words bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] text-[#263746] dark:text-[#F2F6F8]'
                    }
                  >
                    <span className="sr-only">{isUser ? 'You said: ' : 'Assistant: '}</span>
                    {message.text}
                  </div>
                  {!isUser && message.actions?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {message.actions.map((action) => (
                        <button
                          key={`${message.id}-${action.to}`}
                          type="button"
                          onClick={() => handleAction(action)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#168C83]/40 dark:border-[#35B8A9]/50 bg-white dark:bg-[#192630] text-[11px] font-semibold text-[#12716A] dark:text-[#35B8A9] hover:bg-[#168C83] hover:text-white dark:hover:bg-[#35B8A9] dark:hover:text-[#101820] transition-colors text-left"
                        >
                          <span>{action.label}</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="shrink-0 border-t border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] px-3 pt-2.5">
          <div
            className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label="Suggested questions"
          >
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => handleSend(prompt)}
                className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-[11px] font-medium text-[#102A43] dark:text-[#F2F6F8] hover:border-[#168C83] dark:hover:border-[#35B8A9] hover:text-[#12716A] dark:hover:text-[#35B8A9] transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="shrink-0 bg-white dark:bg-[#192630] px-3 pb-2 pt-2 flex items-end gap-2"
        >
          <label htmlFor="civic-assistant-input" className="sr-only">
            Ask the {ASSISTANT_NAME}
          </label>
          <textarea
            id="civic-assistant-input"
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleInputKeyDown}
            rows={1}
            maxLength={500}
            placeholder="Ask a question about CivicTrace..."
            className="flex-1 min-w-0 resize-none max-h-24 rounded-xl border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] px-3 py-2 text-sm text-[#102A43] dark:text-[#F2F6F8] placeholder:text-[#64748B] dark:placeholder:text-[#A6B4BF] focus:border-[#168C83] dark:focus:border-[#35B8A9]"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message"
            title="Send message"
            className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:hover:bg-[#2AA395] text-white dark:text-[#101820] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>

        <p className="shrink-0 bg-white dark:bg-[#192630] px-3 pb-2.5 text-[10px] leading-snug text-[#64748B] dark:text-[#A6B4BF]">
          Answers come from CivicTrace pages. Account help:{' '}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="underline hover:text-[#168C83] dark:hover:text-[#35B8A9]"
          >
            {SUPPORT_EMAIL}
          </a>
        </p>
      </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-controls="civic-assistant-panel"
        aria-label={isOpen ? `Close ${ASSISTANT_NAME}` : `Open ${ASSISTANT_NAME}`}
        title={isOpen ? 'Close assistant' : 'Ask the CivicTrace Assistant'}
        className="pointer-events-auto inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:hover:bg-[#2AA395] text-white dark:text-[#101820] shadow-xl shadow-[#102A43]/25 border border-white/20 transition-colors"
      >
        {isOpen ? (
          <X className="w-6 h-6" aria-hidden="true" />
        ) : (
          <MessageCircle className="w-6 h-6" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
