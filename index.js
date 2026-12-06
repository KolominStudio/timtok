const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const DB_FILE = path.join(__dirname, 'db.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, Date.now() + '-' + Math.round(Math.random() * 1E9) + ext);
    }
});
const upload = multer({ storage });

function makeAvatarDataUri(letter, bgColor) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="${bgColor}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="52" font-weight="bold">${letter}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function loadDB() {
    if (!fs.existsSync(DB_FILE)) {
        const initialDB = {
            users: [
                {
                    id: 'user_timofey',
                    name: 'Тимофей',
                    username: 'timtok',
                    password: 'Px+j812ba1',
                    bio: 'Основатель ТимТок | Kolomin Studio',
                    avatar: makeAvatarDataUri('Т', '#fe2c55'),
                    verified: true,
                    role: 'admin',
                    banned: false,
                    followers: [],
                    following: []
                },
                {
                    id: 'user_support',
                    name: 'Поддержка TimTok',
                    username: 'support',
                    password: 'support_system_lock_999',
                    bio: 'Официальный аккаунт службы поддержки ТимТок (Kolomin Studio)',
                    avatar: makeAvatarDataUri('S', '#20d5ec'),
                    verified: true,
                    role: 'support',
                    banned: false,
                    followers: [],
                    following: []
                },
                {
                    id: 'user_demo',
                    name: 'Kolomin Studio',
                    username: 'kolominstudio',
                    password: '123',
                    bio: 'Официальный канал студии разработки Kolomin Studio',
                    avatar: makeAvatarDataUri('K', '#7c3aed'),
                    verified: true,
                    role: 'user',
                    banned: false,
                    followers: [],
                    following: []
                }
            ],
            videos: [],
            verifications: [],
            messages: []
        };
        fs.writeFileSync(DB_FILE, JSON.stringify(initialDB, null, 2));
        return initialDB;
    }
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
}

function saveDB(db) {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const db = loadDB();
    const user = db.users.find(u => u.username.toLowerCase() === username.toLowerCase() && u.password === password);
    if (!user) return res.status(401).json({ error: 'Неверный логин или пароль' });
    if (user.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован администратором ТимТок.' });
    res.json({ user });
});

app.post('/api/register', (req, res) => {
    const { name, username, password } = req.body;
    if (!name || !username || !password) return res.status(400).json({ error: 'Заполните все поля' });
    const db = loadDB();
    if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase())) {
        return res.status(400).json({ error: 'Этот логин уже занят' });
    }
    const firstLetter = (name.trim()[0] || 'U').toUpperCase();
    const newUser = {
        id: 'user_' + Date.now(),
        name,
        username: username.replace(/[^a-zA-Z0-9_]/g, ''),
        password,
        bio: 'Новый пользователь ТимТок',
        avatar: makeAvatarDataUri(firstLetter, '#2563eb'),
        verified: false,
        role: 'user',
        banned: false,
        followers: [],
        following: []
    };
    db.users.push(newUser);
    saveDB(db);
    res.json({ user: newUser });
});

app.get('/api/users', (req, res) => {
    const db = loadDB();
    const q = (req.query.q || '').toLowerCase();
    const users = db.users
        .filter(u => !u.banned && (u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)))
        .map(({ password, ...rest }) => rest);
    res.json(users);
});

app.get('/api/users/:id', (req, res) => {
    const db = loadDB();
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    const { password, ...safeUser } = user;
    res.json(safeUser);
});

app.post('/api/users/:id/update', upload.single('avatar'), (req, res) => {
    const db = loadDB();
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

    const { name, username, password, bio, editorId } = req.body;

    if (user.role === 'support' && editorId !== 'user_timofey') {
        return res.status(403).json({ error: 'Только Тимофей может управлять профилем поддержки' });
    }

    if (username && username !== user.username) {
        if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase() && u.id !== user.id)) {
            return res.status(400).json({ error: 'Логин уже занят' });
        }
        user.username = username;
    }
    if (name) user.name = name;
    if (password && password.trim() !== '') user.password = password;
    if (bio !== undefined) user.bio = bio;
    if (req.file) {
        user.avatar = '/uploads/' + req.file.filename;
    }

    saveDB(db);
    res.json({ user });
});

app.post('/api/users/:id/follow', (req, res) => {
    const { currentUserId } = req.body;
    const db = loadDB();
    const targetUser = db.users.find(u => u.id === req.params.id);
    const currentUser = db.users.find(u => u.id === currentUserId);
    if (!targetUser || !currentUser) return res.status(404).json({ error: 'Ошибка пользователя' });

    const isFollowing = currentUser.following.includes(targetUser.id);
    if (isFollowing) {
        currentUser.following = currentUser.following.filter(id => id !== targetUser.id);
        targetUser.followers = targetUser.followers.filter(id => id !== currentUser.id);
    } else {
        currentUser.following.push(targetUser.id);
        targetUser.followers.push(currentUser.id);
    }
    saveDB(db);
    res.json({ following: !isFollowing, followersCount: targetUser.followers.length });
});

app.get('/api/videos', (req, res) => {
    const db = loadDB();
    const enriched = db.videos
        .map(v => {
            const author = db.users.find(u => u.id === v.userId);
            if (!author || author.banned) return null;
            const commentsWithUsers = v.comments.map(c => {
                const cUser = db.users.find(u => u.id === c.userId);
                return {
                    ...c,
                    userName: cUser ? cUser.name : 'Удаленный',
                    username: cUser ? cUser.username : 'deleted',
                    verified: cUser ? cUser.verified : false,
                    avatar: cUser ? cUser.avatar : ''
                };
            });
            return {
                ...v,
                author: {
                    id: author.id,
                    name: author.name,
                    username: author.username,
                    avatar: author.avatar,
                    verified: author.verified,
                    followers: author.followers
                },
                comments: commentsWithUsers
            };
        })
        .filter(Boolean)
        .sort((a, b) => b.createdAt - a.createdAt);
    res.json(enriched);
});

app.post('/api/videos', upload.single('video'), (req, res) => {
    const { userId, description } = req.body;
    if (!req.file) return res.status(400).json({ error: 'Выберите видеофайл' });
    const db = loadDB();
    const newVideo = {
        id: 'vid_' + Date.now(),
        userId,
        url: '/uploads/' + req.file.filename,
        description: description || '',
        likes: [],
        comments: [],
        createdAt: Date.now()
    };
    db.videos.push(newVideo);
    saveDB(db);
    res.json({ video: newVideo });
});

app.post('/api/videos/:id/like', (req, res) => {
    const { userId } = req.body;
    const db = loadDB();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Видео не найдено' });

    if (video.likes.includes(userId)) {
        video.likes = video.likes.filter(id => id !== userId);
    } else {
        video.likes.push(userId);
    }
    saveDB(db);
    res.json({ likes: video.likes });
});

app.post('/api/videos/:id/comment', (req, res) => {
    const { userId, text } = req.body;
    if (!text || !text.trim()) return res.status(400).json({ error: 'Пустой комментарий' });
    const db = loadDB();
    const video = db.videos.find(v => v.id === req.params.id);
    if (!video) return res.status(404).json({ error: 'Видео не найдено' });

    video.comments.push({
        id: 'c_' + Date.now(),
        userId,
        text: text.trim(),
        date: new Date().toISOString()
    });
    saveDB(db);
    res.json({ success: true });
});

app.post('/api/verify/apply', (req, res) => {
    const { userId, fullName, email, link1, link2, link3, link4 } = req.body;
    const db = loadDB();
    const user = db.users.find(u => u.id === userId);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

    db.verifications.push({
        id: 'ver_' + Date.now(),
        userId,
        username: user.username,
        fullName,
        email,
        links: [link1, link2, link3, link4].filter(Boolean),
        status: 'pending',
        createdAt: new Date().toISOString()
    });
    saveDB(db);
    res.json({ success: true });
});

app.get('/api/messages/:userId', (req, res) => {
    const db = loadDB();
    const msgs = db.messages
        .filter(m => m.toUserId === req.params.userId)
        .map(m => {
            const sender = db.users.find(u => u.id === m.fromUserId);
            return {
                ...m,
                senderName: sender ? sender.name : 'Поддержка TimTok',
                senderUsername: sender ? sender.username : 'support',
                senderAvatar: sender ? sender.avatar : '',
                senderVerified: sender ? sender.verified : true
            };
        })
        .sort((a, b) => b.timestamp - a.timestamp);
    res.json(msgs);
});

app.get('/api/admin/data', (req, res) => {
    const { adminId } = req.query;
    const db = loadDB();
    const admin = db.users.find(u => u.id === adminId && u.role === 'admin');
    if (!admin) return res.status(403).json({ error: 'Доступ запрещен' });

    res.json({
        users: db.users,
        verifications: db.verifications.filter(v => v.status === 'pending')
    });
});

app.post('/api/admin/user-action', (req, res) => {
    const { adminId, targetUserId, action } = req.body;
    const db = loadDB();
    const admin = db.users.find(u => u.id === adminId && u.role === 'admin');
    if (!admin) return res.status(403).json({ error: 'Доступ запрещен' });

    const target = db.users.find(u => u.id === targetUserId);
    if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
    if (target.id === 'user_timofey') return res.status(400).json({ error: 'Нельзя применить к главному админу' });

    if (action === 'ban') target.banned = !target.banned;
    if (action === 'verify') target.verified = !target.verified;
    if (action === 'delete') {
        db.users = db.users.filter(u => u.id !== targetUserId);
        db.videos = db.videos.filter(v => v.userId !== targetUserId);
    }

    saveDB(db);
    res.json({ success: true });
});

app.post('/api/admin/verify-decision', (req, res) => {
    const { adminId, requestId, decision } = req.body;
    const db = loadDB();
    const admin = db.users.find(u => u.id === adminId && u.role === 'admin');
    if (!admin) return res.status(403).json({ error: 'Доступ запрещен' });

    const request = db.verifications.find(v => v.id === requestId);
    if (!request) return res.status(404).json({ error: 'Заявка не найдена' });

    const targetUser = db.users.find(u => u.id === request.userId);
    request.status = decision === 'approve' ? 'approved' : 'rejected';

    let messageText = '';
    if (decision === 'approve') {
        if (targetUser) targetUser.verified = true;
        messageText = 'Здравствуйте! Это поддержка TimTok. Ваша заявка на верефикацию профиля одобрена';
    } else {
        messageText = 'Здравствуйте. Это поддержка TimTok. Ваша заявка была отклонена, так как вы не принадлежите известной личности, или компании.';
    }

    db.messages.push({
        id: 'msg_' + Date.now(),
        fromUserId: 'user_support',
        toUserId: request.userId,
        text: messageText,
        timestamp: Date.now()
    });

    saveDB(db);
    res.json({ success: true });
});

app.listen(PORT, () => {
    console.log(`Сервер ТимТок (Kolomin Studio) запущен на порту ${PORT}`);
});
