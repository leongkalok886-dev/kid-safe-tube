import { useCallback, useEffect, useState } from 'react';
import { Delete, ShieldCheck } from 'lucide-react';
import type { ParentLockConfig } from '../types';
import { generateMathChallenge, type MathChallenge } from '../utils/mathLock';
import './ParentGate.css';

interface ParentGateProps {
  lockConfig: ParentLockConfig;
  onUnlock: () => void;
  onCancel: () => void;
}

export function ParentGate({ lockConfig, onUnlock, onCancel }: ParentGateProps) {
  const [mathChallenge, setMathChallenge] = useState<MathChallenge>(() => generateMathChallenge());
  const [inputValue, setInputValue] = useState<string>('');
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
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && lockConfig.mode === 'math') {
        e.preventDefault();
        verifyMath(inputValue);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, handleBackspace, inputValue, lockConfig.mode, onCancel, verifyMath]);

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
          <ShieldCheck size={30} />
        </div>

        <h2 id="parent-gate-title" className="gate-title">
          家長安全鎖
        </h2>
        <p className="gate-subtitle">
          {lockConfig.mode === 'math'
            ? '請家長計出下面條數以進入設定'
            : '請輸入 4 位數家長 PIN 碼'}
        </p>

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
              className="gate-key-btn"
              onClick={() => appendDigit(digit)}
            >
              {digit}
            </button>
          ))}
          <button
            id="gate-key-clear"
            type="button"
            className="gate-key-btn gate-key-btn--action"
            onClick={handleClear}
          >
            清除
          </button>
          <button
            id="gate-key-0"
            type="button"
            className="gate-key-btn"
            onClick={() => appendDigit('0')}
          >
            0
          </button>
          <button
            id="gate-key-backspace"
            type="button"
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
            className="btn-tactile btn-outline"
            onClick={onCancel}
          >
            返去睇片
          </button>
        </div>
      </div>
    </div>
  );
}
