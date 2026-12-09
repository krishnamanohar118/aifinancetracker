import { useEffect, useRef, useState } from "react";
import { Bot, MessageCircle, Send, X } from "lucide-react";
import api from "../services/api";

const suggestions = [
  "How much did I spend this month?",
  "How much is left in my budgets?",
  "How are my savings goals progressing?",
  "Were any expenses unusual?",
];

export default function FinanceChatbot() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);
  const messagesRef = useRef(null);
  const requestInFlightRef = useRef(false);
  const previousQuestion = useRef("");

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const messagesNode = messagesRef.current;
    if (!messagesNode) return;

    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    messagesNode.scrollTo({
      top: messagesNode.scrollHeight,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [open, messages, loading]);

  const askAssistant = async (text) => {
    const sourceText = typeof text === "string" ? text : question;
    const questionText = sourceText.trim();

    if (!questionText || requestInFlightRef.current) return;

    requestInFlightRef.current = true;
    setMessages((current) => [...current, { role: "user", content: questionText }]);
    setQuestion("");
    setLoading(true);

    try {
      const { data } = await api.post("/assistant", {
        question: questionText,
        previousQuestion: previousQuestion.current,
      });
      if (typeof data.answer !== "string" || !data.answer.trim()) throw new Error("Missing reply");
      previousQuestion.current = questionText;
      setMessages((current) => [
        ...current,
        { role: "assistant", content: data.answer },
      ]);
    } catch (err) {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: err.status === 401 ? "Sign in again to use the finance assistant."
            : err.response?.data?.message || "The finance assistant is temporarily unavailable. Try again.",
          error: true,
        },
      ]);
    } finally {
      requestInFlightRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="finance-chatbot">
      {open && (
        <section className="chatbot-window" aria-label="Finance assistant">
          <header className="chatbot-header">
            <div className="chatbot-title">
              <div className="chatbot-avatar">
                <Bot size={18} />
              </div>
              <h3>Finance assistant</h3>
            </div>
            <button
              type="button"
              className="chatbot-close"
              onClick={() => setOpen(false)}
              aria-label="Close chatbot"
              title="Close chatbot"
            >
              <X size={18} />
            </button>
          </header>

          <div
            className="chatbot-messages"
            ref={messagesRef}
            role="log"
            aria-label="Conversation"
          >
            {messages.length === 0 && (
              <div className="chatbot-welcome">
                <p>Ask about your spending, budgets, savings, or transactions.</p>
                <div className="quick-questions">
                  {suggestions.map((suggestion) => (
                    <button
                      type="button"
                      key={suggestion}
                      onClick={() => askAssistant(suggestion)}
                      disabled={loading}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message, index) => (
              <div
                className={`chat-message ${
                  message.role === "user" ? "user-message" : "ai-message"
                }`}
                key={`${message.role}-${index}`}
              >
                {message.role === "assistant" && (
                  <div className="message-avatar">
                    <Bot size={13} />
                  </div>
                )}
                <div
                  className={`message-bubble ${
                    message.error ? "chat-error" : ""
                  }`}
                >
                  {message.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="chat-message ai-message">
                <div className="message-avatar">
                  <Bot size={13} />
                </div>
                <div className="message-bubble" role="status">Checking your question…</div>
              </div>
            )}
          </div>

          <form
            className="chatbot-input"
            onSubmit={(event) => {
              event.preventDefault();
              askAssistant();
            }}
          >
            <input
              ref={inputRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about your finances…"
              maxLength={500}
              autoComplete="off"
              aria-label="Ask the finance assistant"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              aria-label="Send message"
              title="Send message"
            >
              <Send size={15} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="chatbot-button"
        onClick={() => setOpen((current) => !current)}
        aria-label={open ? "Close finance assistant" : "Open finance assistant"}
        title={open ? "Close finance assistant" : "Open finance assistant"}
      >
        {open ? <X size={20} /> : <MessageCircle size={22} />}
      </button>
    </div>
  );
}
