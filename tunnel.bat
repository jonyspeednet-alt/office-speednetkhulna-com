@echo y | "C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw [REDACTED] -L 5433:localhost:5432 speeuvmq@[REDACTED] -N -no-antispoof
