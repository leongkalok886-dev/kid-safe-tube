import { useCallback, useEffect, useState } from 'react';
import { Delete, Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react';
import type { ParentLockConfig } from '../types';
import { generateMathChallenge, type MathChallenge } from '../utils/mathLock';
import './ParentGate.css';

interface ParentGateProps {
  lockConfig: ParentLockConfig;
  cloudMode?: boolean;
  adminAuthenticated?: boolean;
  onCloudAdminLogin?: (password: string) => Promise<{ ok: boolean; message?: string }>;
  onUnlock: () => void;
  onCancel: () => void;
}

export function ParentGate({
  lockConfig,
  cloudMode = false,
  adminAuthenticated = false,
  onCloudAdminLogin,
  onUnlock,
  onCancel,
}: ParentGateProps) {
  const needsCloudAdminAuth = cloudMode && !adminAuthenticated && Boolean(onCloudAdminLogin);

  const [mathChallenge, setMathChallenge] = useState<MathChallenge>(() => generateMathChallenge());
  const [inputValue, setInputValue] = useState<string>('');
  const [adminPassword, setAdminPassword] = useState<string>('');
  const [showAdminPassword, setShowAdminPassword] = useState<boolean>(false);
  const [submittingAdmin, setSubmittingAdmin] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isShaking, setIsShaking] = useState<boolean>(false);

  const triggerError = useCallback((msg: string) => {
    setErrorMsg(msg);
    setIsShaking(true);
    window.setTimeout(() => setIsShaking(false), 380);
  }, []);

  const verifyMath = useCallback(
    (raw: string) => {
      if (!raw) return;
      if (Number(raw) === mathChallenge.answer) {
        onUnlock();
      } else {
        setInputValue('');
        setMathChallenge(generateMathChallenge());
        triggerError('答錯咗少少，已換咗一條新題目！');
      }
    },
    [mathChallenge.answer, onUnlock, triggerError]
  );

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCloudAdminLogin || submittingAdmin) return;
    const trimmed = adminPassword.trim();
    if (!trimmed) {
      triggerError('請輸入家長管理密碼');
      return;
    }

    setSubmittingAdmin(true);
    setErrorMsg('');
    const res = await onCloudAdminLogin(trimmed);
    setSubmittingAdmin(false);

    if (res.ok) {
      onUnlock();
    } else {
      setAdminPassword('');
      triggerError(res.message || '家長管理密碼唔啱');
    }
  };

  const appendDigit = useCallback(
    (digit: string) => {
      setErrorMsg('');
      if (lockConfig.mode === 'pin') {
        if (inputValue.length >= 4) return;
        const next = `${inputValue}${digit}`;
        setInputValue(next);
        if (next.length === 4) {
          if (next === lockConfig.pin) {
            onUnlock();
          } else {
            window.setTimeout(() => {
              setInputValue('');
              triggerError('PIN 碼唔啱，請再輸入');
            }, 120);
          }
        }
      } else {
        if (inputValue.length >= 4) return;
        setInputValue(`${inputValue}${digit}`);
      }
    },
    [inputValue, lockConfig.mode, lockConfig.pin, onUnlock, triggerError]
  );

  const handleBackspace = useCallback(() => {
    setErrorMsg('');
    setInputValue((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setErrorMsg('');
    setInputValue('');
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }

      if (needsCloudAdminAuth) {
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && lockConfig.mode === 'math') {
        e.preventDefault();
        verifyMath(inputValue);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    appendDigit,
    handleBackspace,
    inputValue,
    lockConfig.mode,
    needsCloudAdminAuth,
    onCancel,
    verifyMath,
  ]);

  return (
    <div
      className="gate-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="parent-gate-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className={`gate-card ${isShaking ? 'is-shaking' : ''}`}>
        <div className="gate-badge-icon">
          {needsCloudAdminAuth ? <KeyRound size={30} /> : <ShieldCheck size={30} />}
        </div>

        <h2 id="parent-gate-title" className="gate-title">
          {needsCloudAdminAuth ? '雲端家長管理驗證' : '家長安全鎖'}
        </h2>
        <p className="gate-subtitle">
          {needsCloudAdminAuth
            ? '修改頻道／封鎖影片／變更設定前，請輸入獨立家長管理密碼'
            : lockConfig.mode === 'math'
              ? '請家長計出下面條數以進入設定'
              : '請輸入 4 位數家長 PIN 碼'}
        </p>

        {needsCloudAdminAuth ? (
          <form className="gate-admin-form" onSubmit={handleAdminSubmit}>
            <div className="gate-admin-input-row">
              <input
                id="input-admin-password"
                type={showAdminPassword ? 'text' : 'password'}
                className="gate-admin-input"
                placeholder="輸入家長管理密碼..."
                value={adminPassword}
                onChange={(e) => {
                  setErrorMsg('');
                  setAdminPassword(e.target.value);
                }}
                autoFocus
                autoComplete="current-password"
              />
              <button
                type="button"
                data-tv-focusable="true"
                className="btn-tactile btn-outline"
                onClick={() => setShowAdminPassword((v) => !v)}
                aria-label={showAdminPassword ? '隱藏密碼' : '顯示密碼'}
              >
                {showAdminPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <p className="gate-error-msg" role="alert">
              {errorMsg}
            </p>

            <div className="gate-footer-actions">
              <button
                id="btn-admin-submit"
                type="submit"
                data-tv-focusable="true"
                className="btn-tactile btn-sky"
                disabled={!adminPassword.trim() || submittingAdmin}
              >
                {submittingAdmin ? <LoaderCircle size={18} className="spin-icon" /> : null}
                <span>{submittingAdmin ? '驗證中...' : '驗證並進入家長模式'}</span>
              </button>
              <button
                id="btn-gate-cancel"
                type="button"
                data-tv-focusable="true"
                className="btn-tactile btn-outline"
                onClick={onCancel}
              >
                返去睇片
              </button>
            </div>
          </form>
        ) : (
          <>
            {lockConfig.mode === 'math' ? (
              <div className="gate-prompt-box">
                <div id="gate-math-prompt" className="gate-math-question">
                  {mathChallenge.prompt}
                </div>
                <div id="gate-math-answer" className="gate-answer-display">
                  {inputValue || '＿'}
                </div>
              </div>
            ) : (
              <div className="gate-prompt-box">
                <div className="gate-pin-dots" aria-label={`已輸入 ${inputValue.length} 位數字`}>
                  {[0, 1, 2, 3].map((idx) => (
                    <span
                      key={idx}
                      className={`gate-pin-dot ${idx < inputValue.length ? 'is-filled' : ''}`}
                    />
                  ))}
                </div>
              </div>
            )}

            <p className="gate-error-msg" role="alert">
              {errorMsg}
            </p>

            <div className="gate-keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  id={`gate-key-${digit}`}
                  type="button"
                  data-tv-focusable="true"
                  className="gate-key-btn"
                  onClick={() => appendDigit(digit)}
                >
                  {digit}
                </button>
              ))}
              <button
                id="gate-key-clear"
                type="button"
                data-tv-focusable="true"
                className="gate-key-btn gate-key-btn--action"
                onClick={handleClear}
              >
                清除
              </button>
              <button
                id="gate-key-0"
                type="button"
                data-tv-focusable="true"
                className="gate-key-btn"
                onClick={() => appendDigit('0')}
              >
                0
              </button>
              <button
                id="gate-key-backspace"
                type="button"
                data-tv-focusable="true"
                className="gate-key-btn gate-key-btn--action"
                onClick={handleBackspace}
                aria-label="退後一格"
              >
                <Delete size={20} />
              </button>
            </div>

            <div className="gate-footer-actions">
              {lockConfig.mode === 'math' && (
                <button
                  id="btn-gate-submit"
                  type="button"
                  data-tv-focusable="true"
                  className="btn-tactile btn-sky"
                  disabled={!inputValue}
                  onClick={() => verifyMath(inputValue)}
                >
                  確認進入家長模式
                </button>
              )}
              <button
                id="btn-gate-cancel"
                type="button"
                data-tv-focusable="true"
                className="btn-tactile btn-outline"
                onClick={onCancel}
              >
                返去睇片
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
