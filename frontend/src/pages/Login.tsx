import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../auth';
import { Field } from '../components/ui';

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  if (user) return <Navigate to={sp.get('from') || '/'} replace />;
  return (
    <div className="login-wrap">
      <div className="box">
        <h1 style={{ marginBottom: 4 }}>Asset Tracker</h1>
        <p className="muted">Sign in to manage company assets</p>
        <form onSubmit={handleSubmit(async (v) => {
          try { await login(v.email, v.password); nav(sp.get('from') || '/', { replace: true }); }
          catch (e) { toast.error((e as Error).message); }
        })}>
          <Field label="Email" error={errors.email?.message}><input type="email" autoFocus {...register('email')} /></Field>
          <Field label="Password" error={errors.password?.message}><input type="password" {...register('password')} /></Field>
          <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </div>
    </div>
  );
}
