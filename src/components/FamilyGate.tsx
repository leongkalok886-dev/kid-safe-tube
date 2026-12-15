import { useCallback, useEffect, useState } from 'react';
import { Delete, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';
import { assetUrl } from '../utils/assetUrl';
import './FamilyGate.css';

interface FamilyGateProps {
  onVerifyCode: (code: string) => Promise<{ ok: boolean; message?: string }>;
  onSuccess: () => Promise<void> | void;
}

export function FamilyGate({ onVerifyCode, onSuccess }: FamilyGateProps) {
  const [code, setCode] = useState<string>('');
  const [showDigits, setShowDigits] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isShaking, setIsShaking] = useState<boolean>(false);

  const triggerShake = useCallback((msg: string) => {
    setErrorMsg(msg);
    setIsShaking(true);
    window.setTimeout(() => setIsShaking(false), 380);
  }, []);

  const submitCode = useCallback(
    async (value: string) => {
      if (!value || submitting) return;
      setSubmitting(true);
      setErrorMsg('');
      const res = await onVerifyCode(value);
      if (res.ok) {
        await onSuccess();
        return;
      }
      setSubmitting(false);
      setCode('');
      triggerShake(res.message || '家庭存取碼唔啱，請再檢查');
    },
    [onSuccess, onVerifyCode, submitting, triggerShake]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (submitting) return;
      setErrorMsg('');
      setCode((prev) => (prev.length >= 12 ? prev : `${prev}${digit}`));
    },
    [submitting]
  );

  const handleBackspace = useCallback(() => {
    if (submitting) return;
    setErrorMsg('');
    setCode((prev) => prev.slice(0, -1));
  }, [submitting]);

  const handleClear = useCallback(() => {
    if (submitting) return;
    setErrorMsg('');
    setCode('');
  }, [submitting]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault();
        void submitCode(code);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, code, handleBackspace, submitCode]);

  const dotSlots = Math.max(8, code.length);

  return (
    <div className="family-gate-screen" role="dialog" aria-modal="true" aria-labelledby="family-gate-title">
      <div className={`family-gate-card ${isShaking ? 'is-shaking' : ''}`}>
        <img
          src={assetUrl('icons/icon-192.png')}
          alt="乖乖睇圖示"
          className="family-gate-mascot"
        />
        <h1 id="family-gate-title" className="family-gate-title">
          <ShieldCheck size={24} style={{ color: 'var(--accent-sky-dark)' }} />
          <span>私人家庭安全入口</span>
        </h1>
        <p className="family-gate-desc">
          呢個網站只供屋企人私人使用。每部手機／平板／電視首次打開請輸入 8 位數家庭存取碼：
        </p>

        <div className="family-code-box">
          {showDigits ? (
            <div className="family-code-text">{code || '＿＿＿＿＿＿＿＿'}</div>
          ) : (
            <div className="family-code-dots" aria-label={`已輸入 ${code.length} 位存取碼`}>
              {Array.from({ length: dotSlots }).map((_, idx) => (
                <span
                  key={idx}
                  className={`family-code-dot ${idx < code.length ? 'is-filled' : ''}`}
                />
              ))}
            </div>
          )}
        </div>

        <p className="family-gate-error" role="alert">
          {errorMsg}
        </p>

        <div className="family-keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              id={`family-key-${digit}`}
              type="button"
              data-tv-focusable="true"
              className="family-key-btn"
              onClick={() => appendDigit(digit)}
            >
              {digit}
            </button>
          ))}
          <button
            id="family-key-clear"
            type="button"
            data-tv-focusable="true"
            className="family-key-btn family-key-btn--action"
            onClick={handleClear}
          >
            清除
          </button>
          <button
            id="family-key-0"
            type="button"
            data-tv-focusable="true"
            className="family-key-btn"
            onClick={() => appendDigit('0')}
          >
            0
          </button>
          <button
            id="family-key-back"
            type="button"
            data-tv-focusable="true"
            className="family-key-btn family-key-btn--action"
            onClick={handleBackspace}
            aria-label="退後一格"
          >
            <Delete size={20} />
          </button>
        </div>

        <div className="family-gate-actions">
          <button
            id="btn-family-submit"
            type="button"
            data-tv-focusable="true"
            className="btn-tactile btn-sky"
            disabled={!code || submitting}
            onClick={() => void submitCode(code)}
          >
            {submitting ? <LoaderCircle size={18} className="spin-icon" /> : null}
            <span>{submitting ? '驗證中...' : '確認進入'}</span>
          </button>

          <button
            id="btn-family-toggle-digits"
            type="button"
            data-tv-focusable="true"
            className="btn-tactile btn-outline"
            onClick={() => setShowDigits((v) => !v)}
          >
            {showDigits ? <EyeOff size={17} /> : <Eye size={17} />}
            <span>{showDigits ? '隱藏數字' : '顯示輸入數字'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
