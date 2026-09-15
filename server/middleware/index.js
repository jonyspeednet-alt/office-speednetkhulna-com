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
    app.use(helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com", "data:"],
                imgSrc: ["'self'", "data:", "blob:", "https://speednetkhulna.com", "https://ui-avatars.com", "https://*.google.com"],
                connectSrc: ["'self'"],
                frameSrc: ["'none'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
            },
        },
        crossOriginEmbedderPolicy: false,
    }));

    // CORS
    app.use(corsMiddleware);

    // Method override: respect X-HTTP-Method-Override header
    // ONLY allow from trusted internal paths (Apache proxy.php use case)
    app.use((req, res, next) => {
        const override = req.headers['x-http-method-override'];
        if (override && typeof override === 'string' && ['PUT', 'PATCH', 'DELETE'].includes(override.toUpperCase())) {
            // Only allow override for API routes (from Apache proxy)
            if (req.path.startsWith('/api/')) {
                req.method = override.toUpperCase();
            }
        }
        next();
    });

    // Cookie & body parsing
    app.use(cookieParser());
    app.use(bodyParser.urlencoded({ extended: true, limit: '20mb' }));
    app.use(bodyParser.json({ limit: '20mb' }));

    // Static uploads (S12): never let an uploaded file execute as same-origin
    // script — nosniff always, attachment for non-image content.
    app.use('/uploads', express.static(path.join(__dirname, '../../uploads'), {
        maxAge: '1d',
        etag: true,
        setHeaders: (res, filePath) => {
            res.set('X-Content-Type-Options', 'nosniff');
            if (!/\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(filePath || '')) {
                res.set('Content-Disposition', 'attachment');
            }
        },
    }));

    // Request logger (disabled in production by default)
    if (requestLogEnabled) {
        app.use((req, res, next) => {
            if (req.path.startsWith('/assets/') || req.path.startsWith('/uploads/')) return next();
            console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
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
