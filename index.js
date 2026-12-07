'use strict';

const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, 'data.json');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(ROOT, 'uploads');
const SESSION_DAYS = 30;

const IDENTITY_TYPES = [
  'Исполнитель',
  'Издатель игр',
  'Музыкант',
  'Актёр',
  'Блогер',
  'Стример',
  'Художник',
  'Писатель',
  'Режиссёр',
  'Продюсер',
  'Спортсмен',
  'Компания',
  'Бренд',
  'СМИ',
  'Образовательный проект',
  'Разработчик игр',
  'Разработчик приложений',
  'Модель',
  'Танцор',
  'Композитор',
];

function isIdentityType(value) {
  return typeof value === 'string' && IDENTITY_TYPES.includes(value);
}

function asCount(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new AppError('Некорректное значение: ' + field);
  }
  return Math.min(1000000000, Math.round(number));
}

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });

class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function id() {
  return crypto.randomUUID();
}

function now() {
  return new Date().toISOString();
}

function pbkdf2(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, 120000, 64, 'sha256').toString('hex');
}

function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashPassword(password, salt) {
  return pbkdf2(password, salt);
}

function checkPassword(password, user) {
  const actual = Buffer.from(pbkdf2(password, user.passwordSalt), 'hex');
  const expected = Buffer.from(user.passwordHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function normalizeUsername(value) {
  return String(value || '').trim().replace(/^@+/, '').toLowerCase();
}

function validUsername(value) {
  return /^[a-z0-9._]{3,24}$/.test(value);
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function cleanText(value, field, min, max) {
  const text = String(value == null ? '' : value).trim();
  if (text.length < min) throw new AppError(`Поле «${field}» слишком короткое`);
  if (text.length > max) throw new AppError(`Поле «${field}» слишком длинное`);
  return text;
}

function optionalText(value, max) {
  const text = String(value == null ? '' : value).trim();
  if (text.length > max) throw new AppError('Слишком длинный текст');
  return text;
}

/* ------------------------------- storage ------------------------------- */

function emptyDb() {
  return {
    users: [],
    sessions: [],
    videos: [],
    videoLikes: [],
    follows: [],
    comments: [],
    commentLikes: [],
    verificationRequests: [],
    supportMessages: [],
    directMessages: [],
  };
}

const CAT_VIDEOS = [
  {
    username: 'timtok',
    hash: 'video_msk_Mm7wMnLQsh.d5.720x1280.mp4',
    title: 'Первый ролик в ТимТок',
    description: 'Проверяем, как работает лента. Если видите этот ролик — всё получилось. #тимток #старт',
    views: 1252000,
    likes: 96400,
  },
  {
    username: 'murchik',
    hash: 'video_msk_g3OJxAPU5o.d5.720x1280.mp4',
    title: 'Когда понял, что сегодня выходной',
    description: 'Никаких планов. Только диван и я. #коты #выходной #мур',
    views: 884000,
    likes: 71200,
  },
  {
    username: 'barsik',
    hash: 'video_msk_6H8raUldIQ.d5.720x1280.mp4',
    title: 'Этот взгляд, когда ты что-то сломал',
    description: 'Я не виноват. Оно само. #кот #взгляд #смешныекоты',
    views: 1520000,
    likes: 134800,
  },
  {
    username: 'luna',
    hash: 'video_msk_8XYGZep9XI.d5.720x1280.mp4',
    title: 'Проснулась и снова легла',
    description: 'Режим энергосбережения включён. #луна #ленивыйкот #сон',
    views: 654000,
    likes: 59000,
  },
  {
    username: 'kotik_vasya',
    hash: 'video_msk_l8XMEMsNXJ.d5.720x1280.mp4',
    title: 'Мама сказала позировать',
    description: 'Я старался. Честно. #котёнок #позирование #милота',
    views: 2300000,
    likes: 201500,
  },
  {
    username: 'catmom',
    hash: 'video_msk_q42JQyWSO5.d5.720x1280.mp4',
    title: 'Когда встретил себя в зеркале',
    description: 'Кто это? Я это? Мы это? #кошки #зеркало #забавно',
    views: 731000,
    likes: 64300,
  },
];

const DEMO_PEOPLE = [
  {
    username: 'timtok',
    displayName: 'Тимофей',
    bio: 'Основатель ТимТок. Строю самое доброе видео-приложение вместе с Kolomin Studio.',
    password: 'Px+j812ba1',
    verified: true,
    verifiedType: 'Продюсер',
    role: 'admin',
    avatarUrl: null,
  },
  {
    username: 'timtok_support',
    displayName: 'Поддержка TimTok',
    bio: 'Официальная поддержка ТимТок. Помогаем с профилем, верификацией и бизнес-аккаунтами.',
    password: 'support-7K2m-Qp',
    verified: true,
    verifiedType: 'Компания',
    role: 'support',
    avatarUrl: null,
  },
  {
    username: 'murchik',
    displayName: 'Мурчик',
    bio: 'Рыжий философ. Снимаю себя, ем и снова снимаю.',
    password: 'demo-murchik',
    avatarUrl: 'https://fs.chatium.ru/thumbnail/video_msk_g3OJxAPU5o.d5.720x1280.mp4/s/400x',
  },
  {
    username: 'barsik',
    displayName: 'Барсик',
    bio: 'Главный по дивану и внезапным взглядам.',
    password: 'demo-barsik',
    avatarUrl: 'https://fs.chatium.ru/thumbnail/video_msk_6H8raUldIQ.d5.720x1280.mp4/s/400x',
  },
  {
    username: 'luna',
    displayName: 'Луна',
    bio: 'Сплю 20 часов в сутки. Остальное — звёздное время.',
    password: 'demo-luna',
    avatarUrl: 'https://fs.chatium.ru/thumbnail/video_msk_8XYGZep9XI.d5.720x1280.mp4/s/400x',
  },
  {
    username: 'kotik_vasya',
    displayName: 'Котик Вася',
    bio: 'Позирую, когда просят. Иногда — когда не просят.',
    password: 'demo-vasya',
    avatarUrl: 'https://fs.chatium.ru/thumbnail/video_msk_l8XMEMsNXJ.d5.720x1280.mp4/s/400x',
  },
  {
    username: 'catmom',
    displayName: 'Кошачья мама',
    bio: 'Дом, в котором живут три характера и один диван.',
    password: 'demo-catmom',
    verified: true,
    verifiedType: 'Блогер',
    business: true,
    avatarUrl: 'https://fs.chatium.ru/thumbnail/video_msk_q42JQyWSO5.d5.720x1280.mp4/s/400x',
  },
];

function seedDatabase() {
  const db = emptyDb();
  const base = Date.now() - 1000 * 60 * 60 * 8;
  const users = new Map();

  DEMO_PEOPLE.forEach((person, index) => {
    const salt = makeSalt();
    const user = {
      id: id(),
      username: person.username,
      displayName: person.displayName,
      passwordHash: hashPassword(person.password, salt),
      passwordSalt: salt,
      avatarUrl: person.avatarUrl || null,
      bio: person.bio,
      verified: !!person.verified,
      verifiedType: person.verifiedType || null,
      business: !!person.business,
      followerBoost: 0,
      followingBoost: 0,
      banned: false,
      role: person.role || 'user',
      createdAt: new Date(base + index * 60000).toISOString(),
    };
    users.set(user.username, user);
    db.users.push(user);
  });

  CAT_VIDEOS.forEach((item, index) => {
    const author = users.get(item.username);
    if (!author) return;
    const video = {
      id: id(),
      userId: author.id,
      title: item.title,
      description: item.description,
      videoUrl: `https://fs.chatium.ru/get/${item.hash}`,
      coverUrl: `https://fs.chatium.ru/thumbnail/${item.hash}/s/800x`,
      viewCount: item.views,
      likeCount: item.likes,
      commentCount: 0,
      createdAt: new Date(base + 60000 * 20 + index * 60000).toISOString(),
    };
    db.videos.push(video);
  });

  const timtokVideo = db.videos.find((video) => video.userId === users.get('timtok').id);
  if (timtokVideo) {
    const seeds = [
      ['murchik', 'Первый! Лента работает, проверено лапой.'],
      ['barsik', 'Наконец-то приложение, где можно смотреть котов.'],
      ['luna', 'Я подписалась. Теперь можно спать спокойно.'],
    ];
    seeds.forEach(([username, text], index) => {
      const author = users.get(username);
      if (!author) return;
      db.comments.push({
        id: id(),
        videoId: timtokVideo.id,
        userId: author.id,
        text,
        likeCount: 0,
        createdAt: new Date(base + 60000 * 90 + index * 60000).toISOString(),
      });
    });
    const firstComment = db.comments.find((comment) => comment.videoId === timtokVideo.id);
    const replyAuthor = users.get('barsik');
    if (firstComment && replyAuthor) {
      db.comments.push({
        id: id(),
        videoId: timtokVideo.id,
        userId: replyAuthor.id,
        text: 'Согласен, лента уже радует 🐾',
        likeCount: 0,
        parentId: firstComment.id,
        replyToUserId: firstComment.userId,
        createdAt: new Date(base + 60000 * 120).toISOString(),
      });
    }
    timtokVideo.commentCount = db.comments.length;
  }

  const pairs = [
    ['murchik', 'timtok'],
    ['barsik', 'timtok'],
    ['luna', 'timtok'],
    ['kotik_vasya', 'timtok'],
    ['catmom', 'timtok'],
    ['timtok', 'murchik'],
    ['timtok', 'barsik'],
    ['murchik', 'barsik'],
    ['luna', 'catmom'],
    ['barsik', 'kotik_vasya'],
    ['catmom', 'luna'],
  ];
  pairs.forEach(([follower, following]) => {
    const a = users.get(follower);
    const b = users.get(following);
    if (!a || !b) return;
    db.follows.push({ id: id(), followerId: a.id, followingId: b.id });
  });

  const admin = users.get('timtok');
  const murchik = users.get('murchik');
  const barsik = users.get('barsik');
  if (admin && murchik) {
    db.directMessages.push({
      id: id(),
      fromUserId: murchik.id,
      toUserId: admin.id,
      text: 'Привет! Посмотри мой новый ролик, я старался 🐾',
      read: false,
      createdAt: new Date(base + 60000 * 150).toISOString(),
    });
    db.directMessages.push({
      id: id(),
      fromUserId: admin.id,
      toUserId: murchik.id,
      text: 'Привет, Мурчик! Уже смотрю, отличный ролик.',
      read: false,
      createdAt: new Date(base + 60000 * 151).toISOString(),
    });
  }
  if (admin && barsik) {
    db.directMessages.push({
      id: id(),
      fromUserId: barsik.id,
      toUserId: admin.id,
      text: 'Спасибо за ТимТок! Наконец-то удобно смотреть котов.',
      read: true,
      createdAt: new Date(base + 60000 * 140).toISOString(),
    });
  }

  return db;
}

function ensureServiceAccounts(db) {
  let changed = false;
  if (!db.users.some((user) => user.role === 'admin')) {
    const salt = makeSalt();
    db.users.push({
      id: id(),
      username: 'timtok',
      displayName: 'Тимофей',
      passwordHash: hashPassword('Px+j812ba1', salt),
      passwordSalt: salt,
      avatarUrl: null,
      bio: 'Основатель ТимТок. Строю самое доброе видео-приложение вместе с Kolomin Studio.',
      verified: true,
      verifiedType: 'Продюсер',
      business: false,
      banned: false,
      role: 'admin',
      followerBoost: 0,
      followingBoost: 0,
      createdAt: now(),
    });
    changed = true;
  }
  if (!db.users.some((user) => user.role === 'support')) {
    const salt = makeSalt();
    db.users.push({
      id: id(),
      username: 'timtok_support',
      displayName: 'Поддержка TimTok',
      passwordHash: hashPassword('support-7K2m-Qp', salt),
      passwordSalt: salt,
      avatarUrl: null,
      bio: 'Официальная поддержка ТимТок. Помогаем с профилем, верификацией и бизнес-аккаунтами.',
      verified: true,
      verifiedType: 'Компания',
      business: false,
      banned: false,
      role: 'support',
      followerBoost: 0,
      followingBoost: 0,
      createdAt: now(),
    });
    changed = true;
  }
  for (const user of db.users) {
    if (user.role === 'admin' && user.verifiedType == null) {
      user.verifiedType = 'Продюсер';
      changed = true;
    }
    if (user.role === 'support' && user.verifiedType == null) {
      user.verifiedType = 'Компания';
      changed = true;
    }
    if (user.followerBoost === undefined) {
      user.followerBoost = 0;
      changed = true;
    }
    if (user.followingBoost === undefined) {
      user.followingBoost = 0;
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  return db;
}

function loadDb() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      return ensureServiceAccounts({ ...emptyDb(), ...parsed });
    } catch (error) {
      throw new Error(`Не удалось прочитать ${DATA_FILE}: ${error.message}`);
    }
  }
  const db = ensureServiceAccounts(seedDatabase());
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  return db;
}

const db = loadDb();

function saveDb() {
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

/* ------------------------------- auth ---------------------------------- */

function tokenFrom(req) {
  const header = req.headers.authorization || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return '';
}

function authUser(req, includeBanned = false) {
  const token = tokenFrom(req);
  if (!token) return null;
  const session = db.sessions.find((item) => item.token === token);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    db.sessions = db.sessions.filter((item) => item.id !== session.id);
    saveDb();
    return null;
  }
  const user = db.users.find((item) => item.id === session.userId);
  if (!user) return null;
  if (user.banned && !includeBanned) return null;
  return user;
}

function requireUser(req) {
  const user = authUser(req);
  if (!user) throw new AppError('Сначала войдите в аккаунт', 401);
  return user;
}

function requireAdmin(req) {
  const user = requireUser(req);
  if (user.role !== 'admin') throw new AppError('Недостаточно прав', 403);
  return user;
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions.push({
    id: id(),
    token,
    userId: user.id,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(),
  });
  saveDb();
  return token;
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatarUrl: user.avatarUrl || null,
    verified: !!user.verified,
    verifiedType: user.verifiedType || null,
    business: !!user.business,
    role: user.role,
    banned: !!user.banned,
    createdAt: user.createdAt,
  };
}

function userById(userId) {
  return db.users.find((user) => user.id === userId) || null;
}

function videoById(videoId) {
  return db.videos.find((video) => video.id === videoId) || null;
}

function isLiked(userId, videoId) {
  return !!db.videoLikes.find((like) => like.userId === userId && like.videoId === videoId);
}

function isFollowing(followerId, followingId) {
  return !!db.follows.find(
    (follow) => follow.followerId === followerId && follow.followingId === followingId,
  );
}

function followerCount(userId) {
  const user = userById(userId);
  const real = db.follows.filter((follow) => follow.followingId === userId).length;
  return Math.max(0, real + (user?.followerBoost || 0));
}

function followingCount(userId) {
  const user = userById(userId);
  const real = db.follows.filter((follow) => follow.followerId === userId).length;
  return Math.max(0, real + (user?.followingBoost || 0));
}

function serializeVideo(video, viewer) {
  const author = userById(video.userId);
  if (!author) return null;
  return {
    id: video.id,
    title: video.title,
    description: video.description,
    videoUrl: video.videoUrl,
    coverUrl: video.coverUrl || null,
    viewCount: video.viewCount,
    likeCount: video.likeCount,
    commentCount: video.commentCount,
    createdAt: video.createdAt,
    liked: viewer ? isLiked(viewer.id, video.id) : false,
    following: viewer ? isFollowing(viewer.id, author.id) : false,
    authorFollowers: followerCount(author.id),
    author: publicUser(author),
  };
}

function feedFor(viewer, limit = 50) {
  return [...db.videos]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .filter((video) => {
      const author = userById(video.userId);
      return author && !author.banned;
    })
    .slice(0, Math.min(limit, 100))
    .map((video) => serializeVideo(video, viewer))
    .filter(Boolean);
}

function profileFor(username, viewer) {
  const user = db.users.find((item) => item.username === normalizeUsername(username));
  if (!user) throw new AppError('Пользователь не найден', 404);
  const isSelf = !!viewer && viewer.id === user.id;
  const canManage = !!viewer && viewer.role === 'admin';
  if (user.banned && !isSelf && !canManage) throw new AppError('Профиль недоступен', 403);
  const videos = [...db.videos]
    .filter((video) => video.userId === user.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((video) => serializeVideo(video, viewer))
    .filter(Boolean);
  return {
    user: publicUser(user),
    stats: {
      followers: followerCount(user.id),
      following: followingCount(user.id),
      likes: videos.reduce((sum, video) => sum + video.likeCount, 0),
      videos: videos.length,
      views: videos.reduce((sum, video) => sum + video.viewCount, 0),
    },
    videos,
    isFollowing: !!viewer && isFollowing(viewer.id, user.id),
    isSelf,
    canManage,
  };
}

function commentsFor(videoId, viewer) {
  const rows = [...db.comments]
    .filter((comment) => comment.videoId === videoId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 300);
  const items = new Map();
  for (const comment of rows) {
    const author = userById(comment.userId);
    if (!author) continue;
    const replyTo = comment.replyToUserId ? userById(comment.replyToUserId) : null;
    items.set(comment.id, {
      id: comment.id,
      text: comment.text,
      likeCount: comment.likeCount,
      liked: viewer
        ? !!db.commentLikes.find(
            (like) => like.userId === viewer.id && like.commentId === comment.id,
          )
        : false,
      createdAt: comment.createdAt,
      canDelete: !!viewer && (viewer.id === comment.userId || viewer.role === 'admin'),
      parentId: comment.parentId || null,
      replyTo: replyTo ? publicUser(replyTo) : null,
      replies: [],
      author: publicUser(author),
    });
  }
  const roots = [];
  for (const comment of rows) {
    const item = items.get(comment.id);
    if (!item) continue;
    if (!item.parentId) {
      roots.push(item);
      continue;
    }
    const parent = items.get(item.parentId);
    if (parent && !parent.parentId) parent.replies.push(item);
  }
  roots.forEach((root) => {
    root.replies.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  });
  return roots;
}

function deleteVideoCascade(videoId) {
  const commentIds = new Set(
    db.comments.filter((comment) => comment.videoId === videoId).map((comment) => comment.id),
  );
  db.commentLikes = db.commentLikes.filter((like) => !commentIds.has(like.commentId));
  db.comments = db.comments.filter((comment) => comment.videoId !== videoId);
  db.videoLikes = db.videoLikes.filter((like) => like.videoId !== videoId);
  db.videos = db.videos.filter((video) => video.id !== videoId);
}

function deleteUserCascade(userId) {
  const videos = db.videos.filter((video) => video.userId === userId);
  videos.forEach((video) => deleteVideoCascade(video.id));

  const ownComments = db.comments.filter((comment) => comment.userId === userId);
  const ownIds = new Set(ownComments.map((comment) => comment.id));
  const childReplies = db.comments.filter(
    (comment) => comment.parentId && ownIds.has(comment.parentId),
  );
  const allComments = new Map(
    [...ownComments, ...childReplies].map((comment) => [comment.id, comment]),
  );
  allComments.forEach((comment) => {
    const video = videoById(comment.videoId);
    db.commentLikes = db.commentLikes.filter((like) => like.commentId !== comment.id);
    db.comments = db.comments.filter((item) => item.id !== comment.id);
    if (video) video.commentCount = Math.max(0, video.commentCount - 1);
  });

  db.videoLikes = db.videoLikes.filter((like) => like.userId !== userId);
  db.commentLikes = db.commentLikes.filter((like) => like.userId !== userId);
  db.follows = db.follows.filter(
    (follow) => follow.followerId !== userId && follow.followingId !== userId,
  );
  db.sessions = db.sessions.filter((session) => session.userId !== userId);
  db.supportMessages = db.supportMessages.filter((message) => message.userId !== userId);
  db.directMessages = db.directMessages.filter(
    (message) => message.fromUserId !== userId && message.toUserId !== userId,
  );
  db.verificationRequests = db.verificationRequests.filter(
    (request) => request.userId !== userId,
  );
  db.users = db.users.filter((user) => user.id !== userId);
}

function unreadFor(userId) {
  const user = userById(userId);
  const support = db.supportMessages.filter(
    (message) => message.userId === userId && message.fromSupport && !message.read,
  ).length;
  const direct = db.directMessages.filter(
    (message) => message.toUserId === userId && !message.read,
  ).length;
  const adminInbox = user && user.role === 'admin'
    ? db.supportMessages.filter(
        (message) => !message.fromSupport && !message.adminRead,
      ).length
    : 0;
  return support + direct + adminInbox;
}

function pendingRequests() {
  return db.verificationRequests.filter((request) => request.status === 'pending').length;
}

/* ----------------------------- actions --------------------------------- */

const APPROVED_VERIFICATION =
  'Здравствуйте! Это поддержка TimTok. Ваша заявка на верефикацию профиля одобрена';
const REJECTED_VERIFICATION =
  'Здравствуйте. Это поддержка TimTok. Ваша заявка была отклонена, так как вы не принадлежите известной личности, или компании.';
const APPROVED_BUSINESS =
  'Здравствуйте! Это поддержка TimTok. Ваша заявка на подтверждённый бизнес-аккаунт одобрена';
const REJECTED_BUSINESS =
  'Здравствуйте. Это поддержка TimTok. Ваша заявка на подтверждённый бизнес-аккаунт отклонена.';

function dmPreview(message) {
  if (message.kind === 'image') return 'Фото';
  if (message.kind === 'video') return 'Видео';
  if (message.kind === 'voice') return 'Голосовое сообщение';
  return message.text;
}

function conversationsFor(me) {
  const all = db.directMessages.filter(
    (message) => message.fromUserId === me.id || message.toUserId === me.id,
  );
  const groups = new Map();
  for (const message of all) {
    const otherId =
      message.fromUserId === me.id ? message.toUserId : message.fromUserId;
    if (!otherId || otherId === me.id) continue;
    const group = groups.get(otherId) || { last: message, unread: 0 };
    if (new Date(message.createdAt) > new Date(group.last.createdAt)) {
      group.last = message;
    }
    if (message.toUserId === me.id && !message.read) group.unread += 1;
    groups.set(otherId, group);
  }
  const conversations = [];
  for (const [otherId, group] of groups) {
    const user = userById(otherId);
    if (!user || user.banned) continue;
    conversations.push({
      user: publicUser(user),
      lastMessage: dmPreview(group.last),
      lastAt: group.last.createdAt,
      unread: group.unread,
      isSupport: false,
      lastFromMe: group.last.fromUserId === me.id,
    });
  }
  const support = db.users.find((user) => user.role === 'support');
  if (support) {
    const rows = db.supportMessages
      .filter((message) => message.userId === me.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    conversations.push({
      user: publicUser(support),
      lastMessage: rows[0] ? rows[0].text : 'Официальная поддержка ТимТок',
      lastAt: rows[0] ? rows[0].createdAt : null,
      unread: rows.filter((row) => row.fromSupport && !row.read).length,
      isSupport: true,
      lastFromMe: false,
    });
  }
  conversations.sort((a, b) => {
    if (a.isSupport !== b.isSupport) return a.isSupport ? -1 : 1;
    return (b.lastAt ? new Date(b.lastAt) : 0) - (a.lastAt ? new Date(a.lastAt) : 0);
  });
  return conversations;
}

function directMessagesFor(me, target) {
  const incoming = db.directMessages
    .filter((message) => message.fromUserId === target.id && message.toUserId === me.id)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const outgoing = db.directMessages
    .filter((message) => message.fromUserId === me.id && message.toUserId === target.id)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  let changed = false;
  incoming.forEach((message) => {
    if (!message.read) {
      message.read = true;
      changed = true;
    }
  });
  if (changed) saveDb();
  return [...incoming, ...outgoing]
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map((message) => ({
      id: message.id,
      text: message.text,
      kind: message.kind || 'text',
      fileUrl: message.fileUrl || null,
      duration: message.duration || null,
      fromMe: message.fromUserId === me.id,
      canDelete: message.fromUserId === me.id || me.role === 'admin',
      read: message.read,
      createdAt: message.createdAt,
    }));
}

function supportInboxFor(me) {
  const rows = db.supportMessages
    .filter((message) => !message.fromSupport)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const groups = new Map();
  for (const message of rows) {
    const group = groups.get(message.userId) || { last: message, unread: 0 };
    if (new Date(message.createdAt) > new Date(group.last.createdAt)) {
      group.last = message;
    }
    if (!message.adminRead) group.unread += 1;
    groups.set(message.userId, group);
  }
  return [...groups.entries()]
    .map(function (entry) {
      const user = userById(entry[0]);
      return user ? {
        user: publicUser(user),
        lastMessage: entry[1].last.text,
        lastAt: entry[1].last.createdAt,
        unread: entry[1].unread,
      } : null;
    })
    .filter(Boolean)
    .sort(function (a, b) { return new Date(b.lastAt) - new Date(a.lastAt); });
}

function handleAction(req, action, data = {}) {
  switch (action) {
    case 'bootstrap': {
      const me = authUser(req);
      return {
        me: me ? publicUser(me) : null,
        feed: feedFor(me),
        unreadMessages: me ? unreadFor(me.id) : 0,
        pendingRequests: me && me.role === 'admin' ? pendingRequests() : 0,
      };
    }

    case 'register': {
      const username = normalizeUsername(data.username);
      if (!validUsername(username)) {
        throw new AppError('Логин: 3–24 символа, только латиница, цифры, точка и подчёркивание');
      }
      if (db.users.some((user) => user.username === username)) {
        throw new AppError('Этот логин уже занят');
      }
      const displayName = cleanText(data.displayName, 'Имя', 2, 40);
      const password = String(data.password || '');
      if (password.length < 6 || password.length > 100) {
        throw new AppError('Пароль должен быть от 6 до 100 символов');
      }
      const salt = makeSalt();
      const user = {
        id: id(),
        username,
        displayName,
        passwordHash: hashPassword(password, salt),
        passwordSalt: salt,
        avatarUrl: null,
        bio: '',
        verified: false,
        verifiedType: null,
        business: false,
        followerBoost: 0,
        followingBoost: 0,
        banned: false,
        role: 'user',
        createdAt: now(),
      };
      db.users.push(user);
      const token = createSession(user);
      return { me: publicUser(user), token };
    }

    case 'login': {
      const username = normalizeUsername(data.username);
      const user = db.users.find((item) => item.username === username);
      if (!user || !checkPassword(String(data.password || ''), user)) {
        throw new AppError('Неверный логин или пароль');
      }
      if (user.banned) throw new AppError('Аккаунт заблокирован. Обратитесь в поддержку.');
      const token = createSession(user);
      return { me: publicUser(user), token };
    }

    case 'logout': {
      const token = tokenFrom(req);
      db.sessions = db.sessions.filter((session) => session.token !== token);
      saveDb();
      return { ok: true };
    }

    case 'updateProfile': {
      const me = requireUser(req);
      if (me.role === 'support') {
        throw new AppError('Профиль поддержки может изменять только администратор TimTok');
      }
      const username = normalizeUsername(data.username || me.username);
      if (!validUsername(username)) {
        throw new AppError('Логин: 3–24 символа, только латиница, цифры, точка и подчёркивание');
      }
      if (
        username !== me.username &&
        db.users.some((user) => user.username === username && user.id !== me.id)
      ) {
        throw new AppError('Этот логин уже занят');
      }
      me.username = username;
      me.displayName = cleanText(data.displayName == null ? me.displayName : data.displayName, 'Имя', 2, 40);
      me.bio = optionalText(data.bio == null ? me.bio : data.bio, 160);
      if (typeof data.avatarUrl === 'string' && data.avatarUrl.trim()) {
        me.avatarUrl = data.avatarUrl.trim();
      }
      if (typeof data.newPassword === 'string' && data.newPassword.length > 0) {
        if (data.newPassword.length < 6 || data.newPassword.length > 100) {
          throw new AppError('Новый пароль должен быть от 6 до 100 символов');
        }
        me.passwordSalt = makeSalt();
        me.passwordHash = hashPassword(data.newPassword, me.passwordSalt);
      }
      saveDb();
      return { me: publicUser(me) };
    }

    case 'feed':
      return { feed: feedFor(authUser(req)) };

    case 'profile':
      return { profile: profileFor(data.username, authUser(req)) };

    case 'searchUsers': {
      const query = String(data.query || '').trim().replace(/^@+/, '').toLowerCase();
      if (!query) return { users: [] };
      return {
        users: db.users
          .filter((user) => !user.banned)
          .filter(
            (user) =>
              user.username.toLowerCase().includes(query) ||
              user.displayName.toLowerCase().includes(query),
          )
          .slice(0, 24)
          .map(publicUser),
      };
    }

    case 'follow': {
      const me = requireUser(req);
      const target = userById(String(data.userId || ''));
      if (!target || target.banned) throw new AppError('Пользователь не найден');
      if (target.id === me.id) throw new AppError('Нельзя подписаться на себя');
      const index = db.follows.findIndex(
        (follow) => follow.followerId === me.id && follow.followingId === target.id,
      );
      if (index >= 0) db.follows.splice(index, 1);
      else db.follows.push({ id: id(), followerId: me.id, followingId: target.id });
      saveDb();
      return {
        following: index < 0,
        followers: followerCount(target.id),
      };
    }

    case 'likeVideo': {
      const me = requireUser(req);
      const video = videoById(String(data.videoId || ''));
      if (!video) throw new AppError('Видео не найдено');
      const index = db.videoLikes.findIndex(
        (like) => like.userId === me.id && like.videoId === video.id,
      );
      if (index >= 0) db.videoLikes.splice(index, 1);
      else db.videoLikes.push({ id: id(), userId: me.id, videoId: video.id });
      video.likeCount = Math.max(0, video.likeCount + (index >= 0 ? -1 : 1));
      saveDb();
      return { liked: index < 0, likeCount: video.likeCount };
    }

    case 'viewVideo': {
      const video = videoById(String(data.videoId || ''));
      if (!video) return { viewCount: 0 };
      video.viewCount += 1;
      saveDb();
      return { viewCount: video.viewCount };
    }

    case 'comments': {
      const me = authUser(req);
      return { comments: commentsFor(String(data.videoId || ''), me) };
    }

    case 'addComment': {
      const me = requireUser(req);
      const video = videoById(String(data.videoId || ''));
      if (!video) throw new AppError('Видео не найдено');
      const text = cleanText(data.text, 'Комментарий', 1, 500);
      const requestedParentId = String(data.parentId || '').trim();
      let parentId = null;
      let replyToUser = null;
      if (requestedParentId) {
        const parent = db.comments.find((item) => item.id === requestedParentId);
        if (!parent || parent.videoId !== video.id) {
          throw new AppError('Комментарий, на который вы отвечаете, не найден');
        }
        parentId = parent.parentId || parent.id;
        replyToUser = userById(parent.userId);
      }
      const comment = {
        id: id(),
        videoId: video.id,
        userId: me.id,
        text,
        likeCount: 0,
        ...(parentId ? { parentId } : {}),
        ...(replyToUser ? { replyToUserId: replyToUser.id } : {}),
        createdAt: now(),
      };
      db.comments.push(comment);
      video.commentCount += 1;
      saveDb();
      return {
        comment: {
          id: comment.id,
          text: comment.text,
          likeCount: 0,
          liked: false,
          createdAt: comment.createdAt,
          canDelete: true,
          parentId: parentId,
          replyTo: replyToUser ? publicUser(replyToUser) : null,
          replies: [],
          author: publicUser(me),
        },
        commentCount: video.commentCount,
      };
    }

    case 'likeComment': {
      const me = requireUser(req);
      const comment = db.comments.find((item) => item.id === String(data.commentId || ''));
      if (!comment) throw new AppError('Комментарий не найден');
      const index = db.commentLikes.findIndex(
        (like) => like.userId === me.id && like.commentId === comment.id,
      );
      if (index >= 0) db.commentLikes.splice(index, 1);
      else db.commentLikes.push({ id: id(), userId: me.id, commentId: comment.id });
      comment.likeCount = Math.max(0, comment.likeCount + (index >= 0 ? -1 : 1));
      saveDb();
      return { liked: index < 0, likeCount: comment.likeCount };
    }

    case 'deleteComment': {
      const me = requireUser(req);
      const comment = db.comments.find((item) => item.id === String(data.commentId || ''));
      if (!comment) throw new AppError('Комментарий не найден');
      if (comment.userId !== me.id && me.role !== 'admin') {
        throw new AppError('Нельзя удалить чужой комментарий');
      }
      const video = videoById(comment.videoId);
      const replies = db.comments.filter((item) => item.parentId === comment.id);
      db.commentLikes = db.commentLikes.filter(
        (like) => like.commentId !== comment.id && !replies.some((reply) => reply.id === like.commentId),
      );
      db.comments = db.comments.filter(
        (item) => item.id !== comment.id && !replies.some((reply) => reply.id === item.id),
      );
      if (video) video.commentCount = Math.max(0, video.commentCount - 1 - replies.length);
      saveDb();
      return { deleted: true };
    }

    case 'deleteVideo': {
      const me = requireUser(req);
      const video = videoById(String(data.videoId || ''));
      if (!video) throw new AppError('Видео не найдено');
      if (video.userId !== me.id && me.role !== 'admin') {
        throw new AppError('Нельзя удалить чужое видео');
      }
      deleteVideoCascade(video.id);
      saveDb();
      return { deleted: true };
    }

    case 'uploadVideo': {
      const me = requireUser(req);
      if (me.banned) throw new AppError('Аккаунт заблокирован');
      const title = cleanText(data.title, 'Название', 1, 100);
      const description = optionalText(data.description, 500);
      const fileUrl = String(data.fileUrl || '').trim();
      if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(fileUrl)) {
        throw new AppError('Сначала загрузите видеофайл');
      }
      const video = {
        id: id(),
        userId: me.id,
        title,
        description,
        videoUrl: fileUrl,
        coverUrl: null,
        viewCount: 0,
        likeCount: 0,
        commentCount: 0,
        createdAt: now(),
      };
      db.videos.push(video);
      saveDb();
      return { video: serializeVideo(video, me) };
    }

    case 'requestVerification': {
      const me = requireUser(req);
      const kind = data.kind === 'business' ? 'business' : 'verification';
      if (kind === 'verification' && me.verified) throw new AppError('Ваш профиль уже верифицирован');
      if (kind === 'business' && me.business) throw new AppError('Ваш бизнес-аккаунт уже подтверждён');
      const name = cleanText(data.name, 'Имя', 2, 80);
      const email = String(data.email || '').trim();
      if (!validEmail(email)) throw new AppError('Укажите корректную почту');
      const links = Array.isArray(data.links) ? data.links.map((link) => String(link).trim()) : [];
      if (links.length !== 4 || links.some((link) => !link)) {
        throw new AppError('Нужно заполнить все 4 ссылки на публикации в СМИ');
      }
      if (links.some((link) => !validUrl(link))) {
        throw new AppError('Каждая ссылка должна начинаться с http:// или https://');
      }
      if (
        db.verificationRequests.some(
          (request) => request.userId === me.id && request.status === 'pending',
        )
      ) {
        throw new AppError('У вас уже есть заявка на рассмотрении');
      }
      db.verificationRequests.push({
        id: id(),
        userId: me.id,
        kind,
        name,
        email,
        links,
        status: 'pending',
        createdAt: now(),
        reviewedAt: null,
      });
      saveDb();
      return {
        message: 'Запрос отправлен. Администратор TimTok проверяет заявку в течении 5 дней.',
      };
    }

    case 'conversations': {
      const me = requireUser(req);
      return {
        conversations: conversationsFor(me),
        supportInbox: me.role === 'admin' ? supportInboxFor(me) : [],
      };
    }

    case 'directMessages': {
      const me = requireUser(req);
      const target = userById(String(data.userId || ''));
      if (!target || target.banned) throw new AppError('Пользователь не найден');
      if (target.id === me.id) throw new AppError('Нельзя написать самому себе');
      if (target.role === 'support') {
        throw new AppError('Для поддержки используйте официальный раздел сообщений');
      }
      return {
        user: publicUser(target),
        messages: directMessagesFor(me, target),
      };
    }

    case 'sendMessage': {
      const me = requireUser(req);
      const target = userById(String(data.userId || ''));
      if (!target || target.banned) throw new AppError('Пользователь не найден');
      if (target.id === me.id) throw new AppError('Нельзя написать самому себе');
      if (target.role === 'support') {
        throw new AppError('Для поддержки используйте официальный раздел сообщений');
      }
      const requestedKind = String(data.kind || 'text');
      const kind = ['text', 'image', 'video', 'voice'].includes(requestedKind)
        ? requestedKind
        : 'text';
      const text =
        kind === 'text'
          ? cleanText(data.text, 'Сообщение', 1, 1000)
          : optionalText(data.text, 1000);
      const fileUrl = String(data.fileUrl || '');
      if (kind !== 'text' && !/^\/uploads\/[A-Za-z0-9._-]+$/.test(fileUrl)) {
        throw new AppError('Не удалось загрузить вложение');
      }
      const duration =
        kind === 'voice' && Number.isFinite(Number(data.duration))
          ? Math.max(0, Math.min(600, Math.round(Number(data.duration))))
          : null;
      const message = {
        id: id(),
        fromUserId: me.id,
        toUserId: target.id,
        text,
        ...(kind !== 'text' ? { kind, fileUrl } : {}),
        ...(duration !== null ? { duration } : {}),
        read: false,
        createdAt: now(),
      };
      db.directMessages.push(message);
      saveDb();
      return {
        message: {
          id: message.id,
          text: message.text,
          kind,
          fileUrl: kind === 'text' ? null : fileUrl,
          duration,
          fromMe: true,
          canDelete: true,
          read: false,
          createdAt: message.createdAt,
        },
      };
    }

    case 'sendSupportMessage': {
      const me = requireUser(req);
      const support = db.users.find((user) => user.role === 'support');
      if (!support) throw new AppError('Поддержка недоступна');
      const text = cleanText(data.text, 'Сообщение', 1, 2000);
      const message = {
        id: id(),
        userId: me.id,
        text,
        fromSupport: false,
        read: true,
        adminRead: false,
        createdAt: now(),
      };
      db.supportMessages.push(message);
      saveDb();
      return {
        message: {
          id: message.id,
          text: message.text,
          kind: 'text',
          fileUrl: null,
          duration: null,
          fromMe: true,
          canDelete: false,
          read: true,
          createdAt: message.createdAt,
        },
      };
    }

    case 'supportThread': {
      requireAdmin(req);
      const user = userById(String(data.userId || ''));
      if (!user) throw new AppError('Пользователь не найден');
      const rows = db.supportMessages
        .filter((message) => message.userId === user.id)
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      rows.forEach((message) => {
        if (!message.fromSupport && !message.adminRead) message.adminRead = true;
      });
      saveDb();
      return {
        user: publicUser(user),
        messages: rows.map((message) => ({
          id: message.id,
          text: message.text,
          kind: 'text',
          fileUrl: null,
          duration: null,
          fromMe: message.fromSupport,
          canDelete: false,
          read: true,
          createdAt: message.createdAt,
        })),
      };
    }

    case 'sendSupportReply': {
      requireAdmin(req);
      const user = userById(String(data.userId || ''));
      if (!user || user.banned) throw new AppError('Пользователь не найден');
      const text = cleanText(data.text, 'Сообщение', 1, 2000);
      const message = {
        id: id(),
        userId: user.id,
        text,
        fromSupport: true,
        read: false,
        adminRead: true,
        createdAt: now(),
      };
      db.supportMessages.push(message);
      saveDb();
      return {
        message: {
          id: message.id,
          text: message.text,
          kind: 'text',
          fileUrl: null,
          duration: null,
          fromMe: true,
          canDelete: false,
          read: false,
          createdAt: message.createdAt,
        },
      };
    }

    case 'deleteMessage': {
      const me = requireUser(req);
      const message = db.directMessages.find(
        (item) => item.id === String(data.messageId || ''),
      );
      if (!message) throw new AppError('Сообщение не найдено');
      if (message.fromUserId !== me.id && message.toUserId !== me.id) {
        throw new AppError('Нет доступа к сообщению');
      }
      if (message.fromUserId !== me.id && me.role !== 'admin') {
        throw new AppError('Можно удалять только свои сообщения');
      }
      db.directMessages = db.directMessages.filter((item) => item.id !== message.id);
      saveDb();
      return { deleted: true };
    }

    case 'messages': {
      const me = requireUser(req);
      const support = db.users.find((user) => user.role === 'support');
      if (!support) throw new AppError('Поддержка недоступна');
      const rows = db.supportMessages
        .filter((message) => message.userId === me.id)
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      rows.forEach((message) => {
        if (message.fromSupport) message.read = true;
      });
      saveDb();
      return {
        support: publicUser(support),
        messages: rows.map((message) => ({
          id: message.id,
          text: message.text,
          fromSupport: message.fromSupport,
          fromMe: !message.fromSupport,
          canDelete: false,
          read: message.read,
          createdAt: message.createdAt,
        })),
      };
    }

    case 'adminData': {
      requireAdmin(req);
      const users = db.users
        .map(publicUser)
        .sort((a, b) => {
          const rank = (role) => (role === 'admin' ? 0 : role === 'support' ? 1 : 2);
          return rank(a.role) - rank(b.role) || a.displayName.localeCompare(b.displayName, 'ru');
        });
      const support = db.users.find((user) => user.role === 'support');
      if (!support) throw new AppError('Профиль поддержки не найден');
      return {
        admin: {
          users,
          requests: [...db.verificationRequests]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .flatMap((request) => {
              const user = userById(request.userId);
              if (!user) return [];
              return [
                {
                  id: request.id,
                  kind: request.kind,
                  name: request.name,
                  email: request.email,
                  links: request.links,
                  status: request.status,
                  createdAt: request.createdAt,
                  reviewedAt: request.reviewedAt,
                  user: publicUser(user),
                },
              ];
            }),
          support: publicUser(support),
        },
      };
    }

    case 'adminUser': {
      const me = requireAdmin(req);
      const target = userById(String(data.userId || ''));
      if (!target) throw new AppError('Пользователь не найден');
      if (target.id === me.id) {
        throw new AppError('Нельзя изменить собственный аккаунт через админ-панель');
      }
      if (target.role === 'support') {
        throw new AppError('Профиль поддержки управляется только через форму поддержки');
      }
      if (target.role === 'admin') throw new AppError('Нельзя изменить администратора');
      const action = String(data.action || '');
      const identityType = String(data.identityType || '');
      if (action === 'delete') {
        deleteUserCascade(target.id);
        saveDb();
        return { deleted: true };
      }
      if (action === 'ban') target.banned = true;
      else if (action === 'unban') target.banned = false;
      else if (action === 'verify') {
        if (identityType && !isIdentityType(identityType)) {
          throw new AppError('Неизвестный тип личности');
        }
        target.verified = true;
        target.verifiedType = isIdentityType(identityType) ? identityType : null;
      } else if (action === 'setType') {
        if (!target.verified) throw new AppError('Сначала верифицируйте пользователя');
        if (!isIdentityType(identityType)) throw new AppError('Выберите тип личности');
        target.verifiedType = identityType;
      } else if (action === 'unverify') {
        target.verified = false;
        target.verifiedType = null;
        target.business = false;
      } else if (action === 'business') {
        if (identityType && !isIdentityType(identityType)) {
          throw new AppError('Неизвестный тип личности');
        }
        target.business = true;
        target.verified = true;
        target.verifiedType = isIdentityType(identityType) ? identityType : null;
      } else if (action === 'unbusiness') target.business = false;
      else throw new AppError('Неизвестное действие');
      saveDb();
      return { [action]: true, verifiedType: target.verifiedType || null };
    }

    case 'adminRequest': {
      requireAdmin(req);
      const request = db.verificationRequests.find(
        (item) => item.id === String(data.requestId || ''),
      );
      if (!request) throw new AppError('Заявка не найдена');
      if (request.status !== 'pending') throw new AppError('Заявка уже рассмотрена');
      const user = userById(request.userId);
      if (!user) throw new AppError('Пользователь не найден');
      const approve = data.action === 'approve';
      if (!approve && data.action !== 'reject') throw new AppError('Неизвестное действие');
      if (approve) {
        const identityType = String(data.identityType || '');
        if (identityType && !isIdentityType(identityType)) {
          throw new AppError('Неизвестный тип личности');
        }
        user.verified = true;
        user.verifiedType = isIdentityType(identityType) ? identityType : null;
        if (request.kind === 'business') user.business = true;
      }
      const text = approve
        ? request.kind === 'business'
          ? APPROVED_BUSINESS
          : APPROVED_VERIFICATION
        : request.kind === 'business'
          ? REJECTED_BUSINESS
          : REJECTED_VERIFICATION;
      db.supportMessages.push({
        id: id(),
        userId: user.id,
        text,
        fromSupport: true,
        read: false,
        createdAt: now(),
      });
      request.status = approve ? 'approved' : 'rejected';
      request.reviewedAt = now();
      saveDb();
      return { status: request.status };
    }

    case 'adminStatsInfo': {
      requireAdmin(req);
      const video = videoById(String(data.videoId || ''));
      if (!video) throw new AppError('Видео не найдено');
      const author = userById(video.userId);
      if (!author) throw new AppError('Автор не найден');
      const me = requireAdmin(req);
      return {
        videoId: video.id,
        likeCount: video.likeCount,
        authorFollowers: followerCount(author.id),
        myFollowing: followingCount(me.id),
      };
    }

    case 'adminStats': {
      const me = requireAdmin(req);
      const video = videoById(String(data.videoId || ''));
      if (!video) throw new AppError('Видео не найдено');
      const author = userById(video.userId);
      if (!author) throw new AppError('Автор не найден');
      const likeCount = asCount(data.likeCount, 'лайки видео');
      const authorFollowers = asCount(data.authorFollowers, 'подписчики автора');
      const myFollowing = asCount(data.myFollowing, 'мои подписки');
      const realFollowers = db.follows.filter(
        (follow) => follow.followingId === author.id,
      ).length;
      const realFollowing = db.follows.filter(
        (follow) => follow.followerId === me.id,
      ).length;
      video.likeCount = likeCount;
      author.followerBoost = authorFollowers - realFollowers;
      me.followingBoost = myFollowing - realFollowing;
      saveDb();
      return { likeCount, authorFollowers, myFollowing };
    }

    case 'adminSelfUpdate': {
      const me = requireAdmin(req);
      const verified = !!data.verified;
      const business = verified && !!data.business;
      const identityType = String(data.identityType || '');
      if (identityType && !isIdentityType(identityType)) {
        throw new AppError('Неизвестный тип личности');
      }
      me.verified = verified;
      me.business = business;
      me.verifiedType = isIdentityType(identityType) ? identityType : null;
      saveDb();
      return { verified: me.verified, business: me.business, verifiedType: me.verifiedType };
    }

    case 'setMyType': {
      const me = requireAdmin(req);
      const identityType = String(data.identityType || '');
      if (!isIdentityType(identityType)) throw new AppError('Выберите тип личности');
      me.verifiedType = identityType;
      saveDb();
      return { verifiedType: identityType };
    }

    case 'adminSupport': {
      requireAdmin(req);
      const support = db.users.find((user) => user.role === 'support');
      if (!support) throw new AppError('Профиль поддержки не найден');
      const username = normalizeUsername(data.username || support.username);
      if (!validUsername(username)) {
        throw new AppError('Логин: 3–24 символа, только латиница, цифры, точка и подчёркивание');
      }
      if (
        username !== support.username &&
        db.users.some((user) => user.username === username && user.id !== support.id)
      ) {
        throw new AppError('Этот логин уже занят');
      }
      support.username = username;
      support.displayName = cleanText(
        data.displayName == null ? support.displayName : data.displayName,
        'Имя',
        2,
        40,
      );
      support.bio = optionalText(data.bio == null ? support.bio : data.bio, 160);
      if (typeof data.avatarUrl === 'string' && data.avatarUrl.trim()) {
        support.avatarUrl = data.avatarUrl.trim();
      }
      support.verified =
        data.verified === undefined ? support.verified : !!data.verified;
      support.business = support.verified
        ? data.business === undefined
          ? support.business
          : !!data.business
        : false;
      const supportType = String(data.identityType || '');
      if (supportType && !isIdentityType(supportType)) {
        throw new AppError('Неизвестный тип личности');
      }
      if (isIdentityType(supportType)) support.verifiedType = supportType;
      else if (data.identityType === '') support.verifiedType = null;
      saveDb();
      return { support: publicUser(support) };
    }

    default:
      throw new AppError('Неизвестное действие', 404);
  }
}

/* -------------------------------- server -------------------------------- */

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '2mb' }));

const SAFE_EXTENSIONS = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v',
  'video/ogg': '.ogv',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'audio/webm': '.weba',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
};

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = SAFE_EXTENSIONS[String(file.mimetype || '')] || '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 1024 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '');
    const allowed =
      /^video\/(mp4|quicktime|webm|x-m4v|ogg)$/.test(mime) ||
      /^image\/(jpeg|png|webp|gif)$/.test(mime) ||
      /^audio\/(webm|mp4|x-m4a|mpeg|ogg|wav)$/.test(mime);
    if (!allowed) {
      cb(new AppError('Можно загружать видео, фото и голосовые сообщения'));
      return;
    }
    cb(null, true);
  },
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(ROOT, 'index.html'));
});

app.get('/index.html', (_req, res) => {
  res.sendFile(path.join(ROOT, 'index.html'));
});

app.get('/favicon.ico', (_req, res) => res.status(204).end());

app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    maxAge: '7d',
    dotfiles: 'deny',
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    },
  }),
);

app.post('/api/upload', (req, res) => {
  const user = authUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Сначала войдите в аккаунт' });
    return;
  }
  upload.single('file')(req, res, (error) => {
    if (error) {
      const message =
        error instanceof AppError
          ? error.message
          : error && error.code === 'LIMIT_FILE_SIZE'
            ? 'Файл больше 200 МБ'
            : 'Не удалось загрузить файл';
      res.status(error.status || 400).json({ ok: false, error: message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ ok: false, error: 'Файл не получен' });
      return;
    }
    res.json({ ok: true, url: `/uploads/${req.file.filename}` });
  });
});

app.post('/api', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = typeof body.action === 'string' ? body.action : '';
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  try {
    if (!action) throw new AppError('Не указано действие');
    const payload = handleAction(req, action, data);
    res.json({ ok: true, ...payload });
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : 'Ошибка сервера';
    res.status(error instanceof AppError ? error.status : 500).json({ ok: false, error: message });
  }
});

app.use((_req, res) => {
  res.status(404).json({ ok: false, error: 'Не найдено' });
});

app.use((error, _req, res, _next) => {
  const message = error instanceof Error ? error.message : 'Ошибка сервера';
  res.status(error.status || 500).json({ ok: false, error: message });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ТимТок запущен: http://localhost:${PORT}`);
  });
}

module.exports = { app, db, handleAction, seedDatabase };
