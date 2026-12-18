import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';
import { CapelliLogo } from './CapelliLogo';

interface AuthScreenProps {
  initialized: boolean;
  envPasscodeConfigured: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({ initialized, envPasscodeConfigured, onAuthenticated }: AuthScreenProps) {
  const isSetupMode = !initialized && !envPasscodeConfigured;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (isSetupMode && password !== confirmPassword) {
      setError('As senhas digitadas não coincidem.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = isSetupMode ? '/api/auth/setup' : '/api/auth/login';
      const body = isSetupMode ? { name, email, password } : { email, password };
      const data = await apiFetch<{ token: string; user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível autenticar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-white flex items-stretch">
      <div className="w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-6 relative hidden lg:block overflow-hidden border-r border-neutral-800/80">
          {!heroImgFailed ? (
            <img
              src={`${import.meta.env.BASE_URL}src/assets/images/capelli_salon_hero_1797547348781.jpg`}
              alt="Interior do salão CAPELLI em preto, mármore claro e detalhes dourados"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover opacity-85"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-neutral-900 via-[#15130E] to-[#0B0B0D]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/45 to-transparent" />
          <div className="absolute bottom-10 left-10 right-10">
            <div className="flex items-center gap-3 mb-4">
              <CapelliLogo size={42} />
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-wide text-white">CAPELLI</h1>
                <p className="text-sm text-[#D6B87A]">Gestão inteligente para salões de beleza</p>
              </div>
            </div>
            <p className="text-sm text-neutral-300 leading-relaxed max-w-md">
              Administre fichas de clientes, agenda sem conflitos com inteligência artificial, estoque de
              produtos, finanças e atendimento em um ambiente reservado e protegido.
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10 bg-[#0B0B0D]">
          <div className="w-full max-w-md">
            <div className="flex items-center gap-3 mb-8 lg:hidden">
              <CapelliLogo size={38} />
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-wide text-white">CAPELLI</h1>
                <p className="text-xs text-[#D6B87A]">Gestão inteligente para salões de beleza</p>
              </div>
            </div>

            <div className="bg-white text-neutral-950 rounded-2xl border border-neutral-200 p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-2 text-xs text-neutral-500 mb-2">
                <Lock className="w-3.5 h-3.5 text-[#A8843E]" />
                <span>{isSetupMode ? 'Configuração Inicial' : 'Acesso Restrito'}</span>
              </div>

              <h2 className="font-display text-3xl font-semibold text-neutral-950 text-balance">
                {isSetupMode ? 'Criar conta da proprietária' : 'Entrar no CAPELLI'}
              </h2>
              <p className="text-sm text-neutral-600 mt-1.5 mb-6">
                {isSetupMode
                  ? 'Defina as credenciais principais para proteger os dados do seu salão e de suas clientes.'
                  : envPasscodeConfigured && !initialized
                    ? 'Informe seu e-mail e o código de acesso configurado no servidor para iniciar.'
                    : 'Entre com seu e-mail e senha autorizados.'}
              </p>

              {error && (
                <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {isSetupMode && (
                  <div>
                    <label htmlFor="auth-name" className="block text-sm font-medium text-neutral-800 mb-1.5">
                      Nome completo da proprietária
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex.: Mariana Silva"
                      className="w-full h-11 px-3.5 rounded-lg border border-neutral-300 bg-white text-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-sm font-medium text-neutral-800 mb-1.5">
                    E-mail
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@seusalao.com"
                    className="w-full h-11 px-3.5 rounded-lg border border-neutral-300 bg-white text-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                </div>

                <div>
                  <label htmlFor="auth-pass" className="block text-sm font-medium text-neutral-800 mb-1.5">
                    {envPasscodeConfigured && !initialized ? 'Código de acesso' : 'Senha'}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-pass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-neutral-300 bg-white text-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-1 top-1 h-9 w-9 flex items-center justify-center rounded-md text-neutral-500 hover:text-neutral-900"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isSetupMode && (
                  <div>
                    <label htmlFor="auth-pass-confirm" className="block text-sm font-medium text-neutral-800 mb-1.5">
                      Confirmar senha
                    </label>
                    <input
                      id="auth-pass-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a senha"
                      className="w-full h-11 px-3.5 rounded-lg border border-neutral-300 bg-white text-neutral-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-lg bg-[#0B0B0D] text-white font-medium text-sm hover:bg-neutral-800 active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
                >
                  {loading
                    ? 'Verificando...'
                    : isSetupMode
                      ? 'Ativar minha conta e entrar'
                      : 'Entrar no sistema'}
                </button>
              </form>

              <div className="mt-6 pt-4 border-t border-neutral-200 flex items-start gap-2.5 text-xs text-neutral-600">
                <ShieldCheck className="w-4 h-4 text-[#A8843E] shrink-0 mt-0.5" />
                <span>
                  Dados armazenados de forma privada no servidor com controle de sessão e recursos de
                  conformidade com a LGPD.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
