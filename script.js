/* =========================================================
   Nimbus Auth — script.js
   Modular vanilla JS: tab switching, validation, password
   visibility, strength meter, theme persistence, toasts.
   No external dependencies. Easy to wire up to a real API:
   see the two TODO markers near the bottom.
   ========================================================= */

(function () {
  'use strict';

  /* ---------------------------------------------------------
     Small helpers
     --------------------------------------------------------- */
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  // Requires 8+ chars, at least one uppercase, one lowercase, one digit, one special char.
  const STRONG_PW_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

  // Base URL of the Express API. Same-origin by default since server.js
  // serves this frontend directly; override if hosting them separately.
  const API_BASE = window.NIMBUS_API_BASE || '';

  /**
   * Thin wrapper around fetch() for the auth API. Throws an Error whose
   * `.payload` holds the parsed JSON body (so callers can read field
   * errors), and whose `.status` holds the HTTP status code.
   */
  async function apiRequest(path, { method = 'POST', body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (networkErr) {
      const err = new Error('Could not reach the server. Check your connection and try again.');
      err.status = 0;
      err.payload = null;
      throw err;
    }

    const payload = await response.json().catch(() => null);
    if (payload === null) {
      // The response wasn't JSON at all — most likely this request hit a
      // static file server (like VS Code Live Server) instead of the
      // actual Express backend, which would have returned a 404 HTML page.
      const err = new Error(
        `Server returned an unexpected response (status ${response.status}). ` +
        'Make sure the Express backend is running (`npm start`) and that you are ' +
        'viewing the app at its address (default http://localhost:4000), not a separate static server.'
      );
      err.status = response.status;
      err.payload = null;
      throw err;
    }
    if (!response.ok) {
      const err = new Error(payload.error || 'Request failed.');
      err.status = response.status;
      err.payload = payload;
      throw err;
    }
    return payload;
  }

  /* ---------------------------------------------------------
     SESSION — stores the JWT + user returned by the API
     --------------------------------------------------------- */
  const SessionModule = (() => {
    const TOKEN_KEY = 'nimbus-token';

    function save(token) {
      localStorage.setItem(TOKEN_KEY, token);
    }
    function get() {
      return localStorage.getItem(TOKEN_KEY);
    }
    function clear() {
      localStorage.removeItem(TOKEN_KEY);
    }
    return { save, get, clear };
  })();

  /* ---------------------------------------------------------
     1. THEME (dark mode) — persisted in localStorage
     --------------------------------------------------------- */
  const ThemeModule = (() => {
    const STORAGE_KEY = 'nimbus-theme';
    const toggleBtn = $('#themeToggle');

    function apply(theme) {
      document.documentElement.setAttribute('data-theme', theme);
      toggleBtn.setAttribute('aria-pressed', String(theme === 'dark'));
    }

    function init() {
      const saved = localStorage.getItem(STORAGE_KEY);
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const theme = saved || (prefersDark ? 'dark' : 'light');
      apply(theme);

      toggleBtn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        apply(next);
        localStorage.setItem(STORAGE_KEY, next);
      });
    }

    return { init };
  })();

  /* ---------------------------------------------------------
     2. TABS — animated switch between Login / Sign Up
     --------------------------------------------------------- */
  const TabsModule = (() => {
    const tabLogin = $('#tabLogin');
    const tabSignup = $('#tabSignup');
    const indicator = $('#tabsIndicator');
    const track = $('#formTrack');

    function setMode(mode) {
      const isSignup = mode === 'signup';

      tabLogin.classList.toggle('is-active', !isSignup);
      tabSignup.classList.toggle('is-active', isSignup);
      tabLogin.setAttribute('aria-selected', String(!isSignup));
      tabSignup.setAttribute('aria-selected', String(isSignup));

      indicator.classList.toggle('is-right', isSignup);
      track.classList.toggle('is-signup', isSignup);
    }

    function init() {
      tabLogin.addEventListener('click', () => setMode('login'));
      tabSignup.addEventListener('click', () => setMode('signup'));
    }

    return { init, setMode };
  })();

  /* ---------------------------------------------------------
     3. PASSWORD VISIBILITY TOGGLE (eye icon)
     --------------------------------------------------------- */
  const PasswordVisibilityModule = (() => {
    function init() {
      $$('.field__eye').forEach((btn) => {
        btn.addEventListener('click', () => {
          const targetId = btn.getAttribute('data-target');
          const input = document.getElementById(targetId);
          const eyeIcon = $('.icon-eye', btn);
          const eyeOffIcon = $('.icon-eye-off', btn);

          const showing = input.type === 'text';
          input.type = showing ? 'password' : 'text';
          eyeIcon.hidden = !showing;
          eyeOffIcon.hidden = showing;
          btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        });
      });
    }
    return { init };
  })();

  /* ---------------------------------------------------------
     4. FIELD VALIDATION — shared engine
     --------------------------------------------------------- */
  const ValidationModule = (() => {
    /**
     * Marks a field input as valid or invalid, toggling the
     * error message and border color classes.
     */
    function setFieldState(input, errorEl, message) {
      const isValid = message === '';
      input.classList.toggle('is-valid', isValid && input.value.length > 0);
      input.classList.toggle('is-invalid', !isValid);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.classList.toggle('is-shown', !isValid);
      }
      return isValid;
    }

    function validateRequired(input, errorEl, label) {
      const value = input.value.trim();
      if (!value) return setFieldState(input, errorEl, `${label} is required.`);
      return setFieldState(input, errorEl, '');
    }

    function validateEmail(input, errorEl) {
      const value = input.value.trim();
      if (!value) return setFieldState(input, errorEl, 'Email is required.');
      if (!EMAIL_RE.test(value)) return setFieldState(input, errorEl, 'Enter a valid email address.');
      return setFieldState(input, errorEl, '');
    }

    function validateUsername(input, errorEl) {
      const value = input.value.trim();
      if (!value) return setFieldState(input, errorEl, 'Username is required.');
      if (value.length < 3) return setFieldState(input, errorEl, 'Username must be at least 3 characters.');
      if (!/^[a-zA-Z0-9_]+$/.test(value)) return setFieldState(input, errorEl, 'Letters, numbers, and underscores only.');
      return setFieldState(input, errorEl, '');
    }

    function validateLoginPassword(input, errorEl) {
      const value = input.value;
      if (!value) return setFieldState(input, errorEl, 'Password is required.');
      return setFieldState(input, errorEl, '');
    }

    function validateStrongPassword(input, errorEl) {
      const value = input.value;
      if (!value) return setFieldState(input, errorEl, 'Password is required.');
      if (value.length < 8) return setFieldState(input, errorEl, 'Use at least 8 characters.');
      if (!STRONG_PW_RE.test(value)) {
        return setFieldState(
          input,
          errorEl,
          'Include uppercase, lowercase, a number, and a special character.'
        );
      }
      return setFieldState(input, errorEl, '');
    }

    function validateConfirm(input, errorEl, passwordInput) {
      const value = input.value;
      if (!value) return setFieldState(input, errorEl, 'Please confirm your password.');
      if (value !== passwordInput.value) return setFieldState(input, errorEl, 'Passwords do not match.');
      return setFieldState(input, errorEl, '');
    }

    return {
      setFieldState,
      validateRequired,
      validateEmail,
      validateUsername,
      validateLoginPassword,
      validateStrongPassword,
      validateConfirm,
    };
  })();

  /* ---------------------------------------------------------
     5. PASSWORD STRENGTH METER + CHARACTER COUNTER
     --------------------------------------------------------- */
  const StrengthMeterModule = (() => {
    const bar = $('#strengthBar');
    const label = $('#strengthLabel');
    const counter = $('#charCounter');

    const LEVELS = [
      { test: (v) => v.length === 0, score: 0, text: 'Password strength' },
      { test: (v) => v.length > 0 && v.length < 8, score: 1, text: 'Too short' },
      { test: (v) => v.length >= 8 && scoreComplexity(v) <= 1, score: 1, text: 'Weak' },
      { test: (v) => v.length >= 8 && scoreComplexity(v) === 2, score: 2, text: 'Fair' },
      { test: (v) => v.length >= 8 && scoreComplexity(v) === 3, score: 3, text: 'Good' },
      { test: (v) => v.length >= 8 && scoreComplexity(v) >= 4, score: 4, text: 'Strong' },
    ];

    function scoreComplexity(value) {
      let score = 0;
      if (/[a-z]/.test(value)) score++;
      if (/[A-Z]/.test(value)) score++;
      if (/\d/.test(value)) score++;
      if (/[^A-Za-z0-9]/.test(value)) score++;
      return score;
    }

    function update(value) {
      const match = LEVELS.slice().reverse().find((l) => l.test(value)) || LEVELS[0];
      bar.className = 'strength-bar' + (match.score > 0 ? ` s-${match.score}` : '');
      label.textContent = match.text;
      label.setAttribute('data-level', String(match.score));
      counter.textContent = `${value.length} / 8+`;
    }

    function init(passwordInput) {
      passwordInput.addEventListener('input', () => update(passwordInput.value));
      update('');
    }

    return { init };
  })();

  /* ---------------------------------------------------------
     6. TOAST NOTIFICATIONS
     --------------------------------------------------------- */
  const ToastModule = (() => {
    const toast = $('#toast');
    const messageEl = $('#toastMessage');
    let hideTimer = null;

    function show(message, duration = 3200) {
      clearTimeout(hideTimer);
      messageEl.textContent = message;
      toast.classList.add('is-visible');
      hideTimer = setTimeout(() => toast.classList.remove('is-visible'), duration);
    }

    return { show };
  })();

  /* ---------------------------------------------------------
     7. BUTTON RIPPLE + LOADING STATE
     --------------------------------------------------------- */
  const ButtonFxModule = (() => {
    function attachRipple(btn) {
      btn.addEventListener('click', (e) => {
        const rect = btn.getBoundingClientRect();
        btn.style.setProperty('--ripple-x', `${e.clientX - rect.left}px`);
        btn.style.setProperty('--ripple-y', `${e.clientY - rect.top}px`);
        btn.classList.remove('is-rippling');
        // Force reflow so the animation can restart on rapid clicks.
        void btn.offsetWidth;
        btn.classList.add('is-rippling');
      });
    }

    function setLoading(btn, isLoading) {
      btn.classList.toggle('is-loading', isLoading);
      btn.disabled = isLoading;
    }

    function init() {
      $$('.btn').forEach(attachRipple);
    }

    return { init, setLoading };
  })();

  /* ---------------------------------------------------------
     8. LOGIN FORM
     --------------------------------------------------------- */
  const LoginFormModule = (() => {
    const form = $('#loginForm');
    const email = $('#loginEmail');
    const password = $('#loginPassword');
    const emailError = $('#loginEmailError');
    const passwordError = $('#loginPasswordError');
    const submitBtn = $('#loginSubmit');
    const rememberMe = $('#rememberMe');
    const REMEMBER_KEY = 'nimbus-remembered-email';

    function isFormValid() {
      const emailOk = EMAIL_RE.test(email.value.trim());
      const passwordOk = password.value.length > 0;
      return emailOk && passwordOk;
    }

    function refreshSubmitState() {
      submitBtn.disabled = !isFormValid();
    }

    function init() {
      // Restore remembered email, if any.
      const remembered = localStorage.getItem(REMEMBER_KEY);
      if (remembered) {
        email.value = remembered;
        rememberMe.checked = true;
        // Trigger the floating label to lift since the field is pre-filled.
        email.dispatchEvent(new Event('input'));
      }

      email.addEventListener('input', () => {
        ValidationModule.validateEmail(email, emailError);
        refreshSubmitState();
      });
      email.addEventListener('blur', () => ValidationModule.validateEmail(email, emailError));

      password.addEventListener('input', () => {
        ValidationModule.validateLoginPassword(password, passwordError);
        refreshSubmitState();
      });
      password.addEventListener('blur', () => ValidationModule.validateLoginPassword(password, passwordError));

      $('#forgotPasswordLink').addEventListener('click', async (e) => {
        e.preventDefault();
        const emailOk = ValidationModule.validateEmail(email, emailError);
        if (!emailOk) {
          ToastModule.show('Enter your email above first.');
          return;
        }
        try {
          const data = await apiRequest('/api/forgot-password', { body: { email: email.value.trim() } });
          ToastModule.show(data.message);
        } catch (err) {
          ToastModule.show(err.message || 'Something went wrong. Please try again.');
        }
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const emailOk = ValidationModule.validateEmail(email, emailError);
        const passwordOk = ValidationModule.validateLoginPassword(password, passwordError);
        if (!emailOk || !passwordOk) return;

        if (rememberMe.checked) {
          localStorage.setItem(REMEMBER_KEY, email.value.trim());
        } else {
          localStorage.removeItem(REMEMBER_KEY);
        }

        ButtonFxModule.setLoading(submitBtn, true);

        try {
          const data = await apiRequest('/api/login', {
            body: { email: email.value.trim(), password: password.value },
          });
          SessionModule.save(data.token);
          ToastModule.show(`Signed in successfully. Welcome back, ${data.user.fullName.split(' ')[0]}!`);
          form.reset();
          email.classList.remove('is-valid');
          password.classList.remove('is-valid');
        } catch (err) {
          // Field-specific errors (e.g. { email: '...' }) come back as err.payload.errors;
          // anything else (network failure, rate limit) is shown as a toast.
          const fieldErrors = err.payload && err.payload.errors;
          if (fieldErrors && fieldErrors.password) {
            ValidationModule.setFieldState(password, passwordError, fieldErrors.password);
          } else if (fieldErrors && fieldErrors.email) {
            ValidationModule.setFieldState(email, emailError, fieldErrors.email);
          } else {
            ToastModule.show(err.message || 'Something went wrong. Please try again.');
          }
        } finally {
          ButtonFxModule.setLoading(submitBtn, false);
          refreshSubmitState();
        }
      });

      refreshSubmitState();
    }

    return { init };
  })();

  /* ---------------------------------------------------------
     9. SIGN UP FORM
     --------------------------------------------------------- */
  const SignupFormModule = (() => {
    const form = $('#signupForm');
    const fullName = $('#signupName');
    const username = $('#signupUsername');
    const email = $('#signupEmail');
    const password = $('#signupPassword');
    const confirm = $('#signupConfirm');
    const terms = $('#termsAccept');

    const nameError = $('#signupNameError');
    const usernameError = $('#signupUsernameError');
    const emailError = $('#signupEmailError');
    const passwordError = $('#signupPasswordError');
    const confirmError = $('#signupConfirmError');
    const termsError = $('#termsError');

    const submitBtn = $('#signupSubmit');

    function isFormValid() {
      const nameOk = fullName.value.trim().length > 0;
      const usernameOk = username.value.trim().length >= 3 && /^[a-zA-Z0-9_]+$/.test(username.value.trim());
      const emailOk = EMAIL_RE.test(email.value.trim());
      const passwordOk = STRONG_PW_RE.test(password.value);
      const confirmOk = confirm.value.length > 0 && confirm.value === password.value;
      const termsOk = terms.checked;
      return nameOk && usernameOk && emailOk && passwordOk && confirmOk && termsOk;
    }

    function refreshSubmitState() {
      submitBtn.disabled = !isFormValid();
    }

    function init() {
      fullName.addEventListener('input', () => {
        ValidationModule.validateRequired(fullName, nameError, 'Full name');
        refreshSubmitState();
      });
      fullName.addEventListener('blur', () => ValidationModule.validateRequired(fullName, nameError, 'Full name'));

      username.addEventListener('input', () => {
        ValidationModule.validateUsername(username, usernameError);
        refreshSubmitState();
      });
      username.addEventListener('blur', () => ValidationModule.validateUsername(username, usernameError));

      email.addEventListener('input', () => {
        ValidationModule.validateEmail(email, emailError);
        refreshSubmitState();
      });
      email.addEventListener('blur', () => ValidationModule.validateEmail(email, emailError));

      password.addEventListener('input', () => {
        ValidationModule.validateStrongPassword(password, passwordError);
        // Re-check confirm field whenever the primary password changes.
        if (confirm.value) ValidationModule.validateConfirm(confirm, confirmError, password);
        refreshSubmitState();
      });
      password.addEventListener('blur', () => ValidationModule.validateStrongPassword(password, passwordError));

      confirm.addEventListener('input', () => {
        ValidationModule.validateConfirm(confirm, confirmError, password);
        refreshSubmitState();
      });
      confirm.addEventListener('blur', () => ValidationModule.validateConfirm(confirm, confirmError, password));

      terms.addEventListener('change', () => {
        termsError.textContent = terms.checked ? '' : 'You must accept the terms to continue.';
        termsError.classList.toggle('is-shown', !terms.checked);
        refreshSubmitState();
      });

      StrengthMeterModule.init(password);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nameOk = ValidationModule.validateRequired(fullName, nameError, 'Full name');
        const usernameOk = ValidationModule.validateUsername(username, usernameError);
        const emailOk = ValidationModule.validateEmail(email, emailError);
        const passwordOk = ValidationModule.validateStrongPassword(password, passwordError);
        const confirmOk = ValidationModule.validateConfirm(confirm, confirmError, password);
        const termsOk = terms.checked;
        if (!termsOk) {
          termsError.textContent = 'You must accept the terms to continue.';
          termsError.classList.add('is-shown');
        }

        if (!(nameOk && usernameOk && emailOk && passwordOk && confirmOk && termsOk)) return;

        ButtonFxModule.setLoading(submitBtn, true);

        try {
          const data = await apiRequest('/api/signup', {
            body: {
              fullName: fullName.value.trim(),
              username: username.value.trim(),
              email: email.value.trim(),
              password: password.value,
              confirmPassword: confirm.value,
            },
          });
          SessionModule.save(data.token);
          ToastModule.show('Account created! Redirecting you to sign in…');
          form.reset();
          [fullName, username, email, password, confirm].forEach((el) => el.classList.remove('is-valid'));
          StrengthMeterModule.init(password);
          setTimeout(() => TabsModule.setMode('login'), 900);
        } catch (err) {
          // Field-specific errors (validation failures, duplicate email/username)
          // come back as err.payload.errors; map each one to its input.
          const fieldErrors = (err.payload && err.payload.errors) || {};
          if (fieldErrors.fullName) ValidationModule.setFieldState(fullName, nameError, fieldErrors.fullName);
          if (fieldErrors.username) ValidationModule.setFieldState(username, usernameError, fieldErrors.username);
          if (fieldErrors.email) ValidationModule.setFieldState(email, emailError, fieldErrors.email);
          if (fieldErrors.password) ValidationModule.setFieldState(password, passwordError, fieldErrors.password);
          if (fieldErrors.confirmPassword) {
            ValidationModule.setFieldState(confirm, confirmError, fieldErrors.confirmPassword);
          }
          if (Object.keys(fieldErrors).length === 0) {
            ToastModule.show(err.message || 'Something went wrong. Please try again.');
          }
        } finally {
          ButtonFxModule.setLoading(submitBtn, false);
          refreshSubmitState();
        }
      });

      refreshSubmitState();
    }

    return { init };
  })();

  /* ---------------------------------------------------------
     10. SOCIAL LOGIN BUTTONS (placeholder handlers)
     --------------------------------------------------------- */
  const SocialAuthModule = (() => {
    function init() {
      const ids = ['#googleLogin', '#githubLogin', '#googleSignup', '#githubSignup'];
      ids.forEach((selector) => {
        const btn = $(selector);
        if (!btn) return;
        btn.addEventListener('click', () => {
          const provider = selector.toLowerCase().includes('google') ? 'Google' : 'GitHub';
          // TODO: redirect to the real OAuth flow, e.g. window.location.href = `/auth/${provider.toLowerCase()}`;
          ToastModule.show(`${provider} sign-in would open here.`);
        });
      });
    }
    return { init };
  })();

  /* ---------------------------------------------------------
     Bootstrap everything once the DOM is ready
     --------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', () => {
    ThemeModule.init();
    TabsModule.init();
    PasswordVisibilityModule.init();
    ButtonFxModule.init();
    LoginFormModule.init();
    SignupFormModule.init();
    SocialAuthModule.init();
  });
})();
