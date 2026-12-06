import { useEffect, useState } from 'react';
import { Delete, Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import { verifyPin } from '../core/security';
import type { SecuritySettings } from '../core/types';

export interface NativeSecurityBridge {
  canUseDeviceAuth?: () => boolean;
  requestDeviceAuth?: () => boolean;
}

export function AppLockGate({
  securitySettings,
  onUnlocked,
}: {
  securitySettings: SecuritySettings;
  onUnlocked: () => void;
}) {
  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const bridge = (window as { PocketLedgerNative?: NativeSecurityBridge })
    .PocketLedgerNative;
  const canBiometric =
    Boolean(securitySettings.useSystemAuth) &&
    Boolean(bridge?.canUseDeviceAuth?.());

  const triggerDeviceAuth = () => {
    bridge?.requestDeviceAuth?.();
  };

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ ok?: boolean }>).detail;
      if (detail?.ok) {
        onUnlocked();
      } else {
        setErrorMsg('系统身份验证未通过，可输入 PIN 码解锁');
      }
    };
    window.addEventListener('pocketledger-auth-result', handler);
    if (canBiometric) {
      triggerDeviceAuth();
    }
    return () => window.removeEventListener('pocketledger-auth-result', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const checkPin = async (nextPin: string) => {
    if (!securitySettings.pinHash || !securitySettings.pinSalt) {
      onUnlocked();
      return;
    }
    const ok = await verifyPin(
      nextPin,
      securitySettings.pinHash,
      securitySettings.pinSalt
    );
    if (ok) {
      setErrorMsg('');
      onUnlocked();
    } else {
      setErrorMsg('PIN 码错误，请重试');
      setPinInput('');
    }
  };

  const handleDigit = (digit: string) => {
    if (pinInput.length >= 6) return;
    const next = pinInput + digit;
    setPinInput(next);
    setErrorMsg('');
    if (next.length >= 4 && securitySettings.pinHash) {
      void verifyPin(
        next,
        securitySettings.pinHash,
        securitySettings.pinSalt ?? ''
      ).then((ok) => {
        if (ok) {
          onUnlocked();
        } else if (next.length === 6) {
          setErrorMsg('PIN 码错误，请重试');
          setPinInput('');
        }
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-between px-6 py-12 safe-pt safe-pb animate-fade-in">
      <div className="flex flex-col items-center text-center space-y-3 pt-6">
        <div className="w-16 h-16 rounded-3xl bg-teal-600/20 border border-teal-500/40 text-teal-400 flex items-center justify-center">
          <Lock size={28} />
        </div>
        <div>
          <div className="text-xl font-bold tracking-tight">简账已锁定</div>
          <div className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
            <ShieldCheck size={13} className="text-teal-400" />
            本地隐私保护 · 请输入 4~6 位 PIN 码
          </div>
        </div>

        {/* PIN Dots */}
        <div className="flex items-center gap-3 pt-4">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className={`w-3 h-3 rounded-full transition-all ${
                idx < pinInput.length
                  ? 'bg-teal-400 scale-110'
                  : 'bg-slate-700'
              }`}
            />
          ))}
        </div>

        {errorMsg && (
          <div className="text-xs text-rose-400 pt-1">{errorMsg}</div>
        )}
      </div>

      {/* Numeric Keypad */}
      <div className="w-full max-w-xs space-y-4">
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="h-14 rounded-2xl bg-slate-800/90 hover:bg-slate-700 text-xl font-semibold tabular-nums active:scale-95 transition"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={!canBiometric}
            onClick={triggerDeviceAuth}
            className="h-14 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-teal-400 disabled:opacity-25 active:scale-95 transition"
            aria-label="生物识别解锁"
          >
            <Fingerprint size={22} />
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="h-14 rounded-2xl bg-slate-800/90 hover:bg-slate-700 text-xl font-semibold tabular-nums active:scale-95 transition"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPinInput((p) => p.slice(0, -1))}
            className="h-14 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 active:scale-95 transition"
            aria-label="退格"
          >
            <Delete size={20} />
          </button>
        </div>

        {pinInput.length >= 4 && (
          <button
            type="button"
            onClick={() => checkPin(pinInput)}
            className="w-full py-3 rounded-2xl bg-teal-600 text-white text-sm font-semibold active:scale-98 transition"
          >
            验证 PIN 解锁
          </button>
        )}

        {canBiometric && (
          <button
            type="button"
            onClick={triggerDeviceAuth}
            className="w-full py-2.5 text-xs text-teal-300 font-medium text-center"
          >
            使用手机指纹 / 面容 / 锁屏密码解锁
          </button>
        )}
      </div>
    </div>
  );
}
