// middleware/index.js — Middleware registration
const express = require('express');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const helmet = require('helmet');
const path = require('path');
const corsMiddleware = require('../config/cors');
const { requestLogEnabled } = require('../config/env');
const { auditLogMiddleware } = require('../utilities/auditLogger');

function applyMiddleware(app) {
    // Gzip compression
    app.use(compression());

    // Security headers via helmet (CSP, HSTS, X-Frame-Options, etc.)
    const isProd = typeof process === 'undefined' || process.env?.NODE_ENV === 'production';
    app.use(helmet({
        frameguard: isProd ? { action: 'sameorigin' } : false,
        contentSecurityPolicy: isProd ? {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com", "data:"],
                imgSrc: ["'self'", "data:", "blob:", "https://speednetkhulna.com", "https://ui-avatars.com", "https://*.google.com"],
                connectSrc: ["'self'"],
                frameSrc: ["'none'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
            },
        } : false,
        crossOriginEmbedderPolicy: false,
        crossOriginOpenerPolicy: isProd ? { policy: 'same-origin' } : false,
        crossOriginResourcePolicy: isProd ? { policy: 'same-origin' } : false,
    }));

    // CORS
    app.use(corsMiddleware);

    // Method override removed (2026-10-03): verb-confusion vector.
    // Apache proxy.php already forwards the real method via CURLOPT_CUSTOMREQUEST.
    // If a legacy client needs it, re-enable behind shared-secret check.

    // Cookie & body parsing (2mb cap: imports use multipart, JSON never legitimately larger)
    app.use(cookieParser());
    app.use(bodyParser.urlencoded({ extended: true, limit: '2mb' }));
    app.use(bodyParser.json({ limit: '2mb' }));

    // NID gate + private subdirectory gate:
    // - files prefixed nid- (employee NID scans) require a fresh login session + nidAccess.
    // - sensitive subdirectories (seals, partner_onboarding, route_visits, partner) require login.
    // Everything else stays public (profile photos, directory).
    // Lazy require avoids any middleware/auth load-order coupling.
    const PRIVATE_UPLOAD_DIRS = new Set(['seals', 'partner_onboarding', 'route_visits', 'partner']);
    app.use('/uploads', (req, res, next) => {
        try {
            const decoded = decodeURIComponent(String(req.path || ''));
            if (decoded.includes('\0')) {
                return res.status(400).json({ message: 'Invalid upload path' });
            }
            // Normalize dot-segments (e.g. /public/../seals/x.png) before checking
            // directory/filename so traversal cannot bypass the gate into express.static.
            const normalized = path.posix.normalize('/' + decoded.replace(/\\/g, '/'));
            const segments = normalized.split('/').filter(Boolean);
            const firstDir = segments.length > 1 ? segments[0].toLowerCase() : '';
            const base = segments[segments.length - 1] || '';
            if (base && base.startsWith('nid-')) {
                // Sensitive documents must honor revocation across all workers.
                req.requireFreshAuth = true;
                return require('./auth')(req, res, (err) => {
                    if (err) return next(err);
                    return require('./nidAccess')(req, res, next);
                });
            }
            if (PRIVATE_UPLOAD_DIRS.has(firstDir)) {
                return require('./auth')(req, res, next);
            }
        } catch (_) { return res.status(400).json({ message: 'Invalid upload path' }); }
        return next();
    });

    // Static uploads (S12): never let an uploaded file execute as same-origin
    // script — nosniff always, attachment for non-image content.
    const uploadsRoot = path.join(__dirname, '../../uploads');
    app.use('/uploads', express.static(uploadsRoot, {
        maxAge: '1d',
        etag: true,
        setHeaders: (res, filePath) => {
            res.set('X-Content-Type-Options', 'nosniff');
            const relDir = path.relative(uploadsRoot, filePath).split(path.sep)[0].toLowerCase();
            if (path.basename(filePath).startsWith('nid-') || PRIVATE_UPLOAD_DIRS.has(relDir)) {
                res.set('Cache-Control', 'private, no-store');
            }
            if (!/\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(filePath || '')) {
                res.set('Content-Disposition', 'attachment');
            }
        },
    }));

    // Request logger (disabled in production by default)
    if (requestLogEnabled) {
        app.use((req, res, next) => {
            if (req.path.startsWith('/assets/') || req.path.startsWith('/uploads/')) return next();
            const safePath = req.path || String(req.url || '').split('?')[0];
            console.log(`[${new Date().toISOString()}] ${req.method} ${safePath}`);
            next();
        });
    }

    // API cache control
    app.use('/api', (req, res, next) => {
        res.set('Cache-Control', req.method === 'GET'
            ? 'private, no-cache, must-revalidate'
            : 'no-store');
        next();
    });

    // Audit logging
    app.use('/api', auditLogMiddleware);
}

module.exports = { applyMiddleware };
