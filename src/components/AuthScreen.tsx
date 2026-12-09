import { useState } from 'react';
import { Clapperboard, Loader2, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { readableError } from '../lib/errors';

type Mode = 'signin' | 'signup';

export default function AuthScreen() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signIn(email.trim(), password);
      } else {
        const { needsConfirm } = await signUp(email.trim(), password);
        if (needsConfirm) {
          setNotice('가입 확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요.');
          setMode('signin');
        }
      }
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : '요청을 처리하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-400/15 ring-1 ring-cyan-300/40">
            <Clapperboard className="text-cyan-300" size={22} />
          </div>
          <div>
            <div className="font-doc text-xl font-medium tracking-wide">FORGE</div>
            <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">
              ENGINEERING SHORTS · 9:16 · 3D
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h1 className="text-lg font-semibold text-slate-100">
            {mode === 'signin' ? '로그인하고 영상 만들기' : '계정 만들기'}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            영상 1편을 만들 때 크레딧 1개가 사용됩니다. 무료 플랜은 매월 5크레딧이 지급됩니다.
          </p>

          <form onSubmit={submit} className="mt-5 space-y-3">
            <label className="block">
              <span className="font-mono-hud text-[10px] tracking-widest text-slate-500">이메일</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-400/20"
              />
            </label>
            <label className="block">
              <span className="font-mono-hud text-[10px] tracking-widest text-slate-500">비밀번호</span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="6자 이상"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-400/20"
              />
            </label>

            {error && <p className="text-xs leading-relaxed text-red-400">{error}</p>}
            {notice && <p className="text-xs leading-relaxed text-emerald-400">{notice}</p>}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-black transition enabled:hover:bg-cyan-400 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 size={15} className="animate-spin" />
              ) : mode === 'signin' ? (
                <LogIn size={15} />
              ) : (
                <UserPlus size={15} />
              )}
              {mode === 'signin' ? '로그인' : '가입하고 5크레딧 받기'}
            </button>
          </form>

          <button
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setError(null);
              setNotice(null);
            }}
            className="mt-4 w-full text-center text-xs text-slate-400 transition hover:text-cyan-200"
          >
            {mode === 'signin' ? '계정이 없나요? 무료로 가입하기' : '이미 계정이 있나요? 로그인'}
          </button>
        </div>
      </div>
    </div>
  );
}
