// controllers/biometricPushController.js
// Handles ZKTeco SenseFace 3A ADMS / PUSH Protocol endpoints (/iclock/...)

const pool = require('../utilities/db');
const { recalculateDailyAttendance } = require('../utilities/attendanceCalculator');
const fs = require('fs');

/**
 * Helper to parse plain text body from ZKTeco devices (tab/newline separated or key=value)
 */
const parsePushBody = (body) => {
  if (typeof body === 'string') return body;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  if (typeof body === 'object') {
    // If parsed as json or urlencoded object with no keys
    const keys = Object.keys(body);
    if (keys.length === 1 && body[keys[0]] === '') return keys[0];
    return JSON.stringify(body);
  }
  return '';
};

/**
 * 1. Device Handshake / Heartbeat / Registry / Data Push
 * URL: /api/biometric/iclock/cdata or /iclock/cdata
 */
const handleCData = async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn || 'UNKNOWN';
    const table = req.query.table || req.query.type || '';
    const rawBody = parsePushBody(req.body);

    // Debug logging to a dedicated file
    try {
      fs.appendFileSync(
        '/tmp/zkteco_debug.log',
        `[${new Date().toISOString()}] ${req.method} /iclock/cdata SN=${sn} table=${table} query=${JSON.stringify(req.query)} bodyLen=${rawBody.length} body=${rawBody.substring(0, 300)}\n`
      );
    } catch (_) {}

    console.log(`[BIOMETRIC] cdata request from SN=${sn}, table=${table}`);

    // If device is requesting server options / handshake configuration
    if (req.query.options === 'all') {
      const configResponse = [
        'GET OPTION FROM: ' + sn,
        'Stamp=9999',
        'OpStamp=9999',
        'PhotoStamp=9999',
        'ErrorDelay=3',
        'Delay=10',
        'TransTimes=00:00;14:05',
        'TransInterval=1',
        'TransFlag=1111111111',
        'TimeZone=6',
        'Realtime=1',
        'Encrypt=0',
        'ServerVersion=2.4.1'
      ].join('\r\n');
      return res.status(200).send(configResponse);
    }

    // Update / Register device in biometric_devices
    // If device pushes its model/push version, update it, else default gracefully
    await pool.query(
      `INSERT INTO biometric_devices (serial_number, device_name, model, status, last_heartbeat, updated_at)
       VALUES ($1, COALESCE($2, 'SenseFace Terminal'), COALESCE($2, 'SenseFace Series'), 'online', NOW(), NOW())
       ON CONFLICT (serial_number) DO UPDATE SET
         status = 'online',
         last_heartbeat = NOW(),
         updated_at = NOW()`,
      [sn, req.query.model || req.query.DeviceModel || null]
    );

    // If device is pushing attendance records (table=attlog or ATTLOG)
    if (table.toLowerCase() === 'attlog') {
      const lines = rawBody.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
      let insertedCount = 0;
      const affectedUsers = new Set();

      for (const line of lines) {
        // Typical ZKTeco attlog format:
        // PIN \t Time \t VerifyState \t VerifyType \t WorkCode
        // Example: 101\t2026-11-18 09:12:00\t0\t15\t0
        const parts = line.split(/[\t,]+/);
        if (parts.length >= 2) {
          const pin = parts[0].trim();
          const timeStr = parts[1].trim();
          const verifyState = parts[2] ? parts[2].trim() : '0';
          const rawVerifyType = parts[3] ? parts[3].trim() : '15';

          // Map ZKTeco verify mode integers to allowed DB enum:
          // 1 = Fingerprint, 2 = Password, 4 = Card, 15 = Face, etc.
          let verifyMode = 'Other';
          if (rawVerifyType === '15' || rawVerifyType.toLowerCase() === 'face') {
            verifyMode = 'Face';
          } else if (rawVerifyType === '1' || rawVerifyType.toLowerCase() === 'fingerprint') {
            verifyMode = 'Fingerprint';
          } else if (rawVerifyType === '4' || rawVerifyType.toLowerCase() === 'card') {
            verifyMode = 'Card';
          } else if (rawVerifyType === '2' || rawVerifyType.toLowerCase() === 'password') {
            verifyMode = 'Password';
          }

          // Match pin with users.biometric_pin or users.employee_id
          const userRes = await pool.query(
            'SELECT id FROM users WHERE biometric_pin = $1 OR employee_id = $1 LIMIT 1',
            [pin]
          );
          const userId = userRes.rows[0]?.id || null;

          try {
            await pool.query(
              `INSERT INTO attendance_logs (
                device_sn,
                biometric_pin,
                user_id,
                punch_time,
                punch_type,
                verify_mode,
                raw_payload
              ) VALUES ($1, $2, $3, $4, 'Check-In', $5, $6)
              ON CONFLICT (device_sn, biometric_pin, punch_time) DO NOTHING`,
              [sn, pin, userId, timeStr, verifyMode, line]
            );
            insertedCount++;

            if (userId) {
              const punchDate = timeStr.split(' ')[0];
              affectedUsers.add(JSON.stringify({ userId, punchDate }));
            }
          } catch (insertErr) {
            console.error('[BIOMETRIC] Punch insert error:', insertErr.message);
          }
        }
      }

      // Recalculate daily attendance summaries for affected users
      for (const itemStr of affectedUsers) {
        const item = JSON.parse(itemStr);
        await recalculateDailyAttendance(item.userId, item.punchDate);
      }

      // ZKTeco protocol expects "OK" or "OK: <count>"
      return res.status(200).send(`OK: ${insertedCount}`);
    }

    // Default handshake response
    return res.status(200).send('OK');
  } catch (err) {
    console.error('[BIOMETRIC] Error in handleCData:', err.message);
    return res.status(200).send('OK'); // Always return 200 OK so device does not retry infinitely
  }
};

/**
 * 2. Device Fetching Commands (Polling /iclock/getrequest)
 */
const handleGetRequest = async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn || 'UNKNOWN';

    // Touch device heartbeat
    await pool.query(
      `UPDATE biometric_devices SET status = 'online', last_heartbeat = NOW() WHERE serial_number = $1`,
      [sn]
    );

    // Check if there is any pending command for this device
    const cmdRes = await pool.query(
      `SELECT id, command_type, command_payload 
       FROM biometric_device_commands 
       WHERE device_sn = $1 AND status = 'pending' 
       ORDER BY id ASC 
       LIMIT 1`,
      [sn]
    );

    if (cmdRes.rows.length === 0) {
      return res.status(200).send('OK');
    }

    const cmd = cmdRes.rows[0];

    // Mark command as sent
    await pool.query(
      `UPDATE biometric_device_commands SET status = 'sent' WHERE id = $1`,
      [cmd.id]
    );

    // ZKTeco command format: C:ID:COMMAND
    // e.g. C:101:AC_UNCONDITIONAL_OPEN
    const zkTecoCmdStr = `C:${cmd.id}:${cmd.command_payload}`;
    console.log(`[BIOMETRIC] Sent command to device ${sn}: ${zkTecoCmdStr}`);

    return res.status(200).send(zkTecoCmdStr);
  } catch (err) {
    console.error('[BIOMETRIC] Error in handleGetRequest:', err.message);
    return res.status(200).send('OK');
  }
};

/**
 * 3. Device Command Execution Result (/iclock/devicecmd)
 */
const handleDeviceCmd = async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn || 'UNKNOWN';
    const rawBody = parsePushBody(req.body);

    console.log(`[BIOMETRIC] Command execution result from SN=${sn}: ${rawBody}`);

    // Parse returned command ID: ID=101&Return=0
    const lines = rawBody.split(/[\r\n]+/).filter(Boolean);
    for (const line of lines) {
      const matchId = line.match(/ID=([0-9]+)/i);
      const matchReturn = line.match(/Return=(-?[0-9]+)/i);

      if (matchId) {
        const cmdId = parseInt(matchId[1], 10);
        const returnCode = matchReturn ? parseInt(matchReturn[1], 10) : 0;
        const status = returnCode === 0 ? 'success' : 'failed';

        await pool.query(
          `UPDATE biometric_device_commands 
           SET status = $1, response_text = $2, executed_at = NOW() 
           WHERE id = $3`,
          [status, line, cmdId]
        );
      }
    }

    return res.status(200).send('OK');
  } catch (err) {
    console.error('[BIOMETRIC] Error in handleDeviceCmd:', err.message);
    return res.status(200).send('OK');
  }
};

module.exports = {
  handleCData,
  handleGetRequest,
  handleDeviceCmd
};
