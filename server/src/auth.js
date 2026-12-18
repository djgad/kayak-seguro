'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { HttpError, newId } = require('./util');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, provider: u.provider, picture: u.picture || null, createdAt: u.createdAt };
}

function createAuth(ctx) {
  const { config, store } = ctx;
  let googleClient = null;

  function sign(user) {
    return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: '30d' });
  }

  function userFromToken(token) {
    if (!token) return null;
    try {
      const payload = jwt.verify(String(token).replace(/^Bearer\s+/i, ''), config.jwtSecret);
      return store.getUser(payload.sub);
    } catch {
      return null;
    }
  }

  function requireAuth(req, res, next) {
    const h = req.get('authorization') || '';
    const m = /^Bearer\s+(.+)$/i.exec(h);
    const user = m ? userFromToken(m[1]) : null;
    if (!user) return next(new HttpError(401, 'Sesión inválida o expirada. Vuelve a iniciar sesión.'));
    req.user = user;
    next();
  }

  function session(user) {
    return { token: sign(user), user: publicUser(user) };
  }

  async function register(body = {}) {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!name) throw new HttpError(400, 'El nombre es obligatorio.');
    if (name.length > 80) throw new HttpError(400, 'El nombre es demasiado largo (máximo 80 caracteres).');
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Ingresa un correo electrónico válido.');
    if (password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres.');
    if (store.findUserByEmail(email)) throw new HttpError(409, 'Ya existe una cuenta con ese correo. Inicia sesión.');
    const user = {
      id: newId('usr'), name, email, provider: 'password',
      passwordHash: await bcrypt.hash(password, config.bcryptRounds),
      createdAt: new Date(ctx.now()).toISOString(),
    };
    store.putUser(user);
    return session(user);
  }

  async function login(body = {}) {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) throw new HttpError(400, 'Ingresa tu correo y contraseña.');
    const user = store.findUserByEmail(email);
    if (user && !user.passwordHash) throw new HttpError(401, 'Esta cuenta se creó con Google. Usa "Iniciar sesión con Google".');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, 'Correo o contraseña incorrectos.');
    return session(user);
  }

  async function google(body = {}) {
    if (!config.googleClientIds.length) {
      throw new HttpError(501, 'El inicio de sesión con Google no está configurado en el servidor. Define GOOGLE_CLIENT_ID en el archivo .env (ID de cliente OAuth de Google Cloud) y reinicia el servidor. Mientras tanto usa correo y contraseña.');
    }
    const idToken = String(body.idToken || '');
    if (!idToken) throw new HttpError(400, 'Falta idToken de Google.');
    googleClient ||= new OAuth2Client();
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({ idToken, audience: config.googleClientIds });
      payload = ticket.getPayload();
    } catch (err) {
      throw new HttpError(401, 'No se pudo verificar la cuenta de Google. Intenta de nuevo.');
    }
    if (!payload || !payload.email) throw new HttpError(401, 'La cuenta de Google no entregó un correo.');
    if (payload.email_verified === false) throw new HttpError(401, 'El correo de la cuenta de Google no está verificado.');
    const email = payload.email.toLowerCase();
    let user = store.findUserByEmail(email);
    if (!user) {
      user = {
        id: newId('usr'), name: payload.name || email.split('@')[0], email, provider: 'google',
        googleSub: payload.sub, picture: payload.picture || null, createdAt: new Date(ctx.now()).toISOString(),
      };
    } else {
      user.googleSub ||= payload.sub;
      if (!user.picture && payload.picture) user.picture = payload.picture;
    }
    store.putUser(user);
    return session(user);
  }

  return { requireAuth, userFromToken, register, login, google, publicUser, sign };
}

module.exports = { createAuth, publicUser };
