import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn() }));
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

  it('creates an account with the name and says when the email must be confirmed', async () => {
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
    expect(await screen.findByText(/We sent a link to b@example.com/)).toBeInTheDocument();
    expect(auth.signUp.mock.calls[0][0]).toMatchObject({ options: { data: { display_name: 'Bilal' } } });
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
