const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'database', 'users.json');

// Configuração do Multer para uploads
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

app.use(cors());
app.use(express.json());

// Servir arquivos estáticos do front-end
app.use(express.static(path.join(__dirname, 'public')));

// Helper: Ler DB
function getDB() {
    try {
        if (!fs.existsSync(DB_PATH)) {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(DB_PATH, JSON.stringify({}), 'utf-8');
        }
        const data = fs.readFileSync(DB_PATH, 'utf-8');
        return JSON.parse(data);
    } catch (err) {
        console.error('Erro ao ler DB:', err);
        return {};
    }
}

// Helper: Escrever DB
function saveDB(db) {
    try {
        fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 4), 'utf-8');
    } catch (err) {
        console.error('Erro ao salvar DB:', err);
    }
}

// Gera ID Aleatório
function generateId() {
    return Math.random().toString(36).substr(2, 8);
}

// --- ROTAS DE AUTENTICAÇÃO ---

app.post('/api/register', (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) return res.status(400).json({ error: 'Preencha todos os campos.' });
    if (password.length < 4) return res.status(400).json({ error: 'Senha deve ter > 4 caracteres.' });

    const db = getDB();

    if (db[email]) return res.status(400).json({ error: 'E-mail indisponível.' });

    db[email] = {
        password: password,
        isBanned: false,
        ip: req.ip || req.connection.remoteAddress || "127.0.0.1",
        servers: []
    };

    saveDB(db);

    const isAdmin = (email === 'suportegravty@gmail.com');
    return res.json({ message: 'Conta criada com sucesso!', email: email, isAdmin: isAdmin });
});

app.post('/api/login', (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) return res.status(400).json({ error: 'Credentials required.' });

    const db = getDB();

    if (!db[email] || db[email].password !== password) {
        return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    }

    if (db[email].isBanned) {
        return res.status(403).json({ error: 'Sua conta foi banida administrativamente.' });
    }

    const isAdmin = (email === 'suportegravty@gmail.com');

    return res.json({
        success: true,
        message: 'Acesso concedido.',
        email: email,
        isAdmin: isAdmin,
        servers: db[email].servers
    });
});

app.post('/api/me', (req, res) => {
    const { email } = req.body;
    const db = getDB();
    if (db[email]) {
        return res.json({ success: true, servers: db[email].servers, isAdmin: email === 'suportegravty@gmail.com' });
    }
    return res.status(404).json({ error: 'Not found' });
});

// --- ROTAS DO USUÁRIO GERAL (OPERAÇÕES NO SERVIDOR) ---

// Power Actions (Ligar, Desligar, Reiniciar)
app.post('/api/servers/power', (req, res) => {
    const { email, serverId, action } = req.body; // action: start, stop, restart
    const db = getDB();

    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });

    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });
    if (server.isSuspended) return res.status(403).json({ error: 'Servidor suspenso pelo Administrador.' });

    if (action === 'start') server.status = 'online';
    else if (action === 'stop') server.status = 'offline';
    else if (action === 'restart') server.status = 'online';

    saveDB(db);
    return res.json({ success: true, message: `Sinal ${action} enviado.`, status: server.status });
});

// Alias Routes para os botões do Console exigidos explicitamente (simula console power)
const handlePowerAlias = (action) => (req, res) => {
    const { email, serverId } = req.body;
    const db = getDB();
    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });
    if (server.isSuspended) return res.status(403).json({ error: 'Servidor suspenso pelo Administrador.' });

    server.status = action === 'stop' ? 'offline' : 'online';
    saveDB(db);
    return res.json({ success: true, message: `Servidor executou a ação: ${action.toUpperCase()}`, status: server.status });
};

app.post('/api/start', handlePowerAlias('start'));
app.post('/api/stop', handlePowerAlias('stop'));
app.post('/api/restart', handlePowerAlias('restart'));

// Rota de Comando (Console interativo)
app.post('/api/command', (req, res) => {
    const { email, serverId, command } = req.body;
    const db = getDB();
    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });
    if (server.isSuspended) return res.status(403).json({ error: 'Servidor suspenso.' });
    if (server.status === 'offline') return res.status(400).json({ error: 'Servidor está offline. O comando não pode ser processado.' });

    // Simular retorno de comando no terminal de um server minecraft ex:
    let responseText = `Comando desconhecido: ${command}. Type "help" for help.`;
    if (command === 'help') responseText = 'Available commands: op, deop, kick, ban, say, list, help';
    else if (command.startsWith('say ')) responseText = `[Server] ${command.substring(4)}`;
    else if (command.startsWith('op ')) responseText = `Oped ${command.substring(3)}`;
    else if (command === 'list') responseText = 'There are 0 of a max 100 players online: ';

    return res.json({ success: true, message: 'Comando processado.', output: responseText });
});

// Upload de Arquivos
app.post('/api/upload', upload.array('files'), (req, res) => {
    // req.body.email e req.body.serverId estao disponíveis, caso se queira validar
    const db = getDB();
    const { email, serverId } = req.body;

    // Autenticacao basica do envio (idealmente teria verificacao do session JWT)
    if (!email || !serverId || !db[email]) return res.status(401).json({ error: "Não autorizado." });

    if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
    }

    return res.json({ success: true, message: `${req.files.length} arquivo(s) upado(s) com sucesso para a nuvem!` });
});

// Arquivos: Ler propriedades
app.post('/api/servers/files/read', (req, res) => {
    const { email, serverId } = req.body;
    const db = getDB();

    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });

    const content = server.properties || "# Propriedades do Servidor\nserver-port=25565\nmotd=A Minecraft Server";
    return res.json({ success: true, content: content });
});

// Arquivos: Salvar propriedades
app.post('/api/servers/files/save', (req, res) => {
    const { email, serverId, content } = req.body;
    const db = getDB();

    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });

    server.properties = content;
    saveDB(db);
    return res.json({ success: true, message: 'Arquivo salvo com sucesso.' });
});

// Startup Config: Salvar
app.post('/api/servers/startup', (req, res) => {
    const { email, serverId, version, command } = req.body;
    const db = getDB();

    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });

    server.startupConfig = { version, command };
    saveDB(db);
    return res.json({ success: true, message: 'Configuração de inicialização atualizada.' });
});

// Backups: Criar novo
app.post('/api/servers/backups/create', (req, res) => {
    const { email, serverId, name } = req.body;
    const db = getDB();

    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });

    if (!server.backups) server.backups = [];
    server.backups.push({
        id: generateId(),
        name: name || `Backup-${new Date().toISOString().split('T')[0]}`,
        date: new Date().toISOString(),
        size: Math.floor(Math.random() * 500) + 50 + "MB" // Fake size
    });

    saveDB(db);
    return res.json({ success: true, message: 'Backup concluído com sucesso.', backups: server.backups });
});

// Subdomínios: Criar
app.post('/api/servers/subdomains', (req, res) => {
    const { email, serverId, subdomain } = req.body;
    const db = getDB();

    if (!db[email]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    const server = db[email].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Servidor não encontrado.' });

    const fullDomain = `${subdomain}.gravty.com`;

    // Checar se já existe globalmente no JSON mockado
    for (let u in db) {
        if (db[u].servers) {
            for (let s of db[u].servers) {
                if (s.subdomains && s.subdomains.includes(fullDomain)) {
                    return res.status(400).json({ error: 'Subdomínio já está em uso.' });
                }
            }
        }
    }

    if (!server.subdomains) server.subdomains = [];
    server.subdomains.push(fullDomain);

    saveDB(db);
    return res.json({ success: true, message: `Subdomínio ${fullDomain} atrelado à porta.`, subdomains: server.subdomains });
});


// --- ROTAS DO PAINEL ADMIN (MASTER) ---

// Retornar todos os usuários para a Tabela Master
app.post('/api/admin/system', (req, res) => {
    const { email } = req.body;
    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });

    const db = getDB();
    const systemData = [];

    for (const [userEmail, userData] of Object.entries(db)) {
        if (!userData.servers) userData.servers = []; // Fallback de compatibilidade

        userData.servers.forEach(sv => {
            systemData.push({
                userEmail: userEmail,
                serverId: sv.id || "LEGACY",
                serverName: sv.name,
                serverPlan: sv.plan || sv.ram || "Basic",
                status: sv.status || "offline",
                isSuspended: sv.isSuspended || false
            });
        });

        if (userData.servers.length === 0) {
            // Usuario sem servidor
            systemData.push({
                userEmail: userEmail,
                serverId: "-",
                serverName: "-",
                serverPlan: "-",
                status: "-",
                isSuspended: false
            });
        }
    }

    return res.json({ success: true, data: systemData });
});

// Retornar lista robusta de Usuários para o Admin
app.post('/api/admin/users', (req, res) => {
    const { email } = req.body;
    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });

    const db = getDB();
    const usersData = [];

    for (const [userEmail, userData] of Object.entries(db)) {
        usersData.push({
            email: userEmail,
            ip: userData.ip || "127.0.0.1",
            isBanned: userData.isBanned || false,
            serverCount: (userData.servers || []).length
        });
    }
    return res.json({ success: true, data: usersData });
});

// Banir / Desbanir um usuário
app.post('/api/admin/users/ban', (req, res) => {
    const { email, targetEmail, banStatus } = req.body;
    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });

    const db = getDB();
    if (!db[targetEmail]) return res.status(404).json({ error: 'Cliente não encontrado no DB.' });

    db[targetEmail].isBanned = banStatus;
    saveDB(db);
    return res.json({ success: true, message: `Usuário ${targetEmail} foi ${banStatus ? 'Banido' : 'Desbanido'} com sucesso.` });
});

// Adição Manual de Servidor Personalizado
app.post('/api/admin/users/assign-manual', (req, res) => {
    const { email, targetEmail, serverName, serverIp, serverRam } = req.body;

    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });
    if (!targetEmail || !serverName || !serverIp) return res.status(400).json({ error: 'Faltam dados essenciais.' });

    const db = getDB();

    if (!db[targetEmail]) return res.status(404).json({ error: 'Cliente não encontrado no DB.' });
    if (!db[targetEmail].servers) db[targetEmail].servers = [];

    db[targetEmail].servers.push({
        id: generateId(),
        name: serverName,
        plan: serverRam || 'N/A',
        manualIp: serverIp,
        status: 'online',
        isSuspended: false,
        properties: "motd=Local Hosted Server",
        startupConfig: { version: "Global", command: "N/A" },
        subdomains: [],
        backups: []
    });

    saveDB(db);
    return res.json({ success: true, message: `Servidor customizado alocado para ${targetEmail}.` });
});

app.post('/api/admin/assign', (req, res) => {
    const { email, targetEmail, serverName, serverPlan } = req.body;

    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });
    if (!targetEmail || !serverName) return res.status(400).json({ error: 'Faltam dados.' });

    const db = getDB();

    if (!db[targetEmail]) {
        return res.status(404).json({ error: 'Cliente não encontrado no DB.' });
    }

    if (!db[targetEmail].servers) db[targetEmail].servers = [];

    db[targetEmail].servers.push({
        id: generateId(),
        name: serverName,
        plan: serverPlan || '4GB',
        status: 'offline',
        isSuspended: false,
        properties: "server-port=25565\nmotd=A GRAVTY Network\nmax-players=100",
        startupConfig: { version: "Java 21", command: "java -Xms128M -Xmx4096M -jar server.jar" },
        subdomains: [],
        backups: []
    });

    saveDB(db);
    return res.json({ success: true, message: `Servidor injetado na conta de ${targetEmail}` });
});

app.post('/api/admin/suspend', (req, res) => {
    const { email, targetEmail, serverId, suspend } = req.body;
    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });

    const db = getDB();
    if (!db[targetEmail]) return res.status(404).json({ error: 'User not found' });

    const server = db[targetEmail].servers.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Server not found' });

    server.isSuspended = suspend;
    if (suspend) server.status = 'offline'; // Força offline ao suspender

    saveDB(db);
    return res.json({ success: true, message: `Servidor ${suspend ? 'suspenso' : 'reativado'} com sucesso.` });
});

app.post('/api/admin/delete', (req, res) => {
    const { email, targetEmail, serverId } = req.body;
    if (email !== 'suportegravty@gmail.com') return res.status(403).json({ error: 'Access denied.' });

    const db = getDB();
    if (!db[targetEmail]) return res.status(404).json({ error: 'User not found' });

    const initialLen = db[targetEmail].servers.length;
    db[targetEmail].servers = db[targetEmail].servers.filter(s => s.id !== serverId);

    if (initialLen === db[targetEmail].servers.length) {
        return res.status(404).json({ error: 'Server not found' });
    }

    saveDB(db);
    return res.json({ success: true, message: `Servidor deletado com sucesso.` });
});

// Redirecionamento SPA genérico
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Iniciar servidor
getDB();

app.listen(PORT, () => {
    console.log(`[GRAVTY] Servidor Elite Node Escutando: http://localhost:${PORT}`);
});
