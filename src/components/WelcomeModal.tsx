import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export const WELCOME_CONTENT = {
  smallHeading: "SEBUAH PESAN SINGKAT DARI MERO",
  title: "UNTUK TEMAN TEMAN  XII-EA SEMUA",
  message: "pertama aku pengen ucapin terimakasih banyak banget buat kalian semua yang udah mau buka web galeri ini, web galeri ini sengaja buat sebagai kenang kenangan kita semua sekelas EA  dan aku bener  bener bikin from scratch manual coding dengan sedikit touch from AI dan aku  bakal seneng banget kalo kalian suka sama  karyaku ini. terimakasih  banyak ya gess  udah mau mampir ke hasil  karyaku ini. semoga  kalian semua suka. Lope u all  guyssss",
  signature: "Meroo aka  Master Audio & Master Vibecoding",
  buttonLabel: "MASUK KE GALERI",
} as const;

const SESSION_KEY = "gallery-ea-welcome-dismissed";

export function WelcomeModal() {
  const [isOpen, setIsOpen] = useState(false);
  const enterButtonRef = useRef<HTMLButtonElement>(null);

  const dismiss = useCallback(() => {
    sessionStorage.setItem(SESSION_KEY, "true");
    setIsOpen(false);
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem(SESSION_KEY) !== "true") {
      setIsOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    enterButtonRef.current?.focus();

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      previouslyFocused?.focus();
    };
  }, [dismiss, isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="welcome-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28 }}
        >
          <motion.section
            role="dialog"
            aria-modal="false"
            aria-labelledby="welcome-title"
            aria-describedby="welcome-message"
            className="welcome-modal window"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="title-bar welcome-title-bar">
              <div className="flex items-center gap-2">
                <span>💌</span>
                <span>PESAN DARI MERO</span>
              </div>
              <div className="title-bar-buttons">
                <button
                  type="button"
                  onClick={dismiss}
                  aria-label="Close welcome message"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="welcome-sparkle welcome-sparkle-one" aria-hidden="true">✦</div>
            <div className="welcome-sparkle welcome-sparkle-two" aria-hidden="true">♡</div>

            <div className="welcome-content">
              <p className="welcome-small">{WELCOME_CONTENT.smallHeading}</p>
              <h1 id="welcome-title" className="welcome-title">
                {WELCOME_CONTENT.title}
              </h1>
              <p id="welcome-message" className="welcome-message">
                {WELCOME_CONTENT.message}
              </p>
              <p className="welcome-signature">{WELCOME_CONTENT.signature}</p>
              <button
                ref={enterButtonRef}
                type="button"
                className="welcome-enter"
                onClick={dismiss}
              >
                {WELCOME_CONTENT.buttonLabel}
              </button>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
