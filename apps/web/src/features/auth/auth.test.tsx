import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn(), resend: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }));
vi.mock('@/auth/AuthProvider', () => ({ useSignedIn: () => null }));
const { feature } = await import('./routes');

const open = (path: string) => render(<RouterProvider router={createMemoryRouter(feature.publicRoutes!, { initialEntries: [path] })} />);

beforeEach(() => vi.resetAllMocks());

describe('login and register', () => {
  it('signs in, and explains a wrong password in plain words', async () => {
    const user = userEvent.setup();
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'invalid_credentials', message: 'Invalid login credentials' } });
    open('/login');
    await user.type(screen.getByLabelText('Email'), 'a@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or the password is wrong.');
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@example.com', password: 'wrong-password' });
  });

  it('creates an account with the name and asks for the code from the email', async () => {
    const user = userEvent.setup();
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    open('/register');
    await user.type(screen.getByLabelText('Your name'), 'Bilal');
    await user.type(screen.getByLabelText('Email'), 'b@example.com');
    await user.type(screen.getByLabelText('Password'), 'long-enough');
    await user.type(screen.getByLabelText('Password again'), 'different');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The two passwords are different.');
    expect(auth.signUp).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Password again'));
    await user.type(screen.getByLabelText('Password again'), 'long-enough');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/We sent a code to b@example.com/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send a new code in/ })).toBeDisabled();

    auth.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired', message: 'Token has expired or is invalid' } });
    await user.type(screen.getByLabelText('Code from the email'), '123 456');
    await user.click(screen.getByRole('button', { name: 'Confirm my email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This code is wrong or too old.');
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'b@example.com', token: '123456', type: 'email' });
    expect(auth.signUp.mock.calls[0][0]).toMatchObject({ options: { data: { display_name: 'Bilal' } } });
  });

  it.each([
    ['the refusal of Supabase', { data: { session: null }, error: { message: 'Use a Google address' } }, 'Use a Google address'],
    ['that the address is taken', { data: { session: null, user: { identities: [] } }, error: null }, 'An account with this email already exists.'],
  ])('shows %s, and asks for no code', async (_what, answer, text) => {
    const user = userEvent.setup();
    auth.signUp.mockResolvedValue(answer);
    open('/register');
    await user.type(screen.getByLabelText('Your name'), 'Sara');
    await user.type(screen.getByLabelText('Email'), 'sara@example.com');
    await user.type(screen.getByLabelText('Password'), 'long-enough');
    await user.type(screen.getByLabelText('Password again'), 'long-enough');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByLabelText('Code from the email')).not.toBeInTheDocument();
  });

  it('sends a new code when somebody signs in before the email is confirmed', async () => {
    const user = userEvent.setup();
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
    auth.resend.mockResolvedValue({ error: null });
    open('/login');
    await user.type(screen.getByLabelText('Email'), 'a@example.com');
    await user.type(screen.getByLabelText('Password'), 'long-enough');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByLabelText('Code from the email')).toBeInTheDocument();
    expect(auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'a@example.com' });
  });

  it('shows and hides the password without losing it or sending the form', async () => {
    const user = userEvent.setup();
    open('/login');
    const password = screen.getByLabelText('Password');
    await user.type(password, 'my-password');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveValue('my-password');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password).toHaveAttribute('type', 'password');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('never says whether an address has an account', async () => {
    const user = userEvent.setup();
    auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    open('/forgot-password');
    await user.type(screen.getByLabelText('Email'), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText(/If an account uses this address/)).toBeInTheDocument();
  });
});
