// controllers/biometricPushController.js
// Handles ZKTeco SenseFace 3A ADMS / PUSH Protocol endpoints (/iclock/...)

const pool = require('../utilities/db');
const { recalculateDailyAttendance } = require('../utilities/attendanceCalculator');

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
    // Raw query/body are never written to disk or logs: they can contain
    // employee PIN/name/card data. Only size and table are recorded.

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
    // If device pushes options table with ~DeviceName, capture true model name and smart default purpose!
    let detectedModel = req.query.model || req.query.DeviceModel || null;
    let autoPurpose = 'Access & Attendance';
    let autoTrackAttendance = true;

    if (table.toLowerCase() === 'options' && rawBody) {
      const devNameMatch = rawBody.match(/~DeviceName=([^,\r\n]+)/i);
      if (devNameMatch) {
        detectedModel = devNameMatch[1].trim();
        // Smart Default: If model is MB10-VL, default to Access Only
        if (/MB10/i.test(detectedModel)) {
          autoPurpose = 'Access Only';
          autoTrackAttendance = false;
        }
      }
    }

    // Determine client remote IP from hardened trust-proxy req.ip (never raw X-Forwarded-For)
    const clientIp = req.ip ? String(req.ip).replace(/^::ffff:/, '') : null;

    await pool.query(
      `INSERT INTO biometric_devices (serial_number, device_name, model, location, purpose, track_attendance, ip_address, status, last_heartbeat, updated_at)
       VALUES ($1, COALESCE($2, 'SenseFace Terminal'), COALESCE($2, 'SenseFace Series'), 'Main Office Entrance', $3, $4, $5, 'online', NOW(), NOW())
       ON CONFLICT (serial_number) DO UPDATE SET
         status = 'online',
         ip_address = COALESCE($5, biometric_devices.ip_address),
         model = COALESCE($2, biometric_devices.model),
         device_name = CASE 
           WHEN biometric_devices.device_name = 'SenseFace Terminal' AND $2 IS NOT NULL THEN $2 
           ELSE biometric_devices.device_name 
         END,
         last_heartbeat = NOW(),
         updated_at = NOW()`,
      [sn, detectedModel, autoPurpose, autoTrackAttendance, clientIp]
    );

    // If device is pushing attendance records (table=attlog or ATTLOG)
    if (table.toLowerCase() === 'attlog') {
      const devRes = await pool.query('SELECT track_attendance FROM biometric_devices WHERE serial_number = $1', [sn]);
      const trackAttendance = devRes.rows[0]?.track_attendance !== false;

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
            'SELECT id, is_night_shift, office_start_time, office_end_time FROM users WHERE biometric_pin = $1 OR employee_id = $1 LIMIT 1',
            [pin]
          );
          const userRow = userRes.rows[0] || null;
          const userId = userRow?.id || null;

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

            // Only trigger attendance summary recalculation if device tracks attendance
            // and the punch came from Face or Fingerprint (Card/Password stay access-only).
            if (userId && trackAttendance && (verifyMode === 'Face' || verifyMode === 'Fingerprint')) {
              const punchDate = timeStr.split(' ')[0];
              affectedUsers.add(JSON.stringify({ userId, punchDate }));

              // Night Shift: If punch is in morning (before 12:00 PM) and user is night shift,
              // it serves as the out-punch for the shift starting on previous day.
              const timePart = timeStr.split(' ')[1] || '';
              const hour = parseInt(timePart.split(':')[0] || '12', 10);
              const isNight = Boolean(userRow.is_night_shift) || (userRow.office_end_time && userRow.office_start_time && userRow.office_end_time < userRow.office_start_time);
              if (hour < 12 && isNight) {
                const parts = punchDate.split('-').map(Number);
                const prevD = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1, 12, 0, 0));
                const prevDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(prevD);
                affectedUsers.add(JSON.stringify({ userId, punchDate: prevDateStr }));
              }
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

    // ───────────────────────────────────────────────────────────────
    // If device is pushing operational logs (table=operlog or OPERLOG)
    // When a user is registered or edited on one terminal, ZKTeco pushes:
    // "USER PIN=1\tName=...\tPri=0\tCard=4015158\tGrp=1..."
    // We capture this and broadcast to all OTHER biometric devices!
    // ───────────────────────────────────────────────────────────────
    if (table.toLowerCase() === 'operlog' || table.toLowerCase() === 'user') {
      const lines = rawBody.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        // Detect User Info payload: USER PIN=xxx or USERINFO PIN=xxx
        if (/^USER(INFO)?\s+PIN=/i.test(line)) {
          const pinMatch = line.match(/PIN=([^\t\r\n]+)/i);
          const nameMatch = line.match(/Name=([^\t\r\n]*)/i);
          const cardMatch = line.match(/Card=([^\t\r\n]*)/i);
          const priMatch = line.match(/Pri=([^\t\r\n]*)/i);
          const grpMatch = line.match(/Grp=([^\t\r\n]*)/i);

          const sanitizeField = (val, maxLen = 64) => String(val || '').replace(/[\t\r\n]/g, ' ').trim().slice(0, maxLen);
          const pin = sanitizeField(pinMatch ? pinMatch[1] : '', 32);
          const name = sanitizeField(nameMatch ? nameMatch[1] : '', 64);
          const card = sanitizeField(cardMatch ? cardMatch[1] : '', 32);
          const rawPri = sanitizeField(priMatch ? priMatch[1] : '0', 4);
          const rawGrp = sanitizeField(grpMatch ? grpMatch[1] : '1', 8);
          const pri = /^\d{1,2}$/.test(rawPri) ? rawPri : '0';
          const grp = /^\d{1,4}$/.test(rawGrp) ? rawGrp : '1';

          if (/^[A-Za-z0-9_-]{1,32}$/.test(pin)) {
            console.log(`[BIOMETRIC] Auto-Sync user record received from SN=${sn}`);

            // Find all OTHER online devices
            const otherDevicesRes = await pool.query(
              `SELECT serial_number FROM biometric_devices WHERE serial_number <> $1`,
              [sn]
            );

            // Construct standard ZKTeco SET_USER command payload:
            // "DATA UPDATE USERINFO PIN=xxx\tName=xxx\tPri=0\tCard=xxx\tGrp=1"
            const cmdPayload = `DATA UPDATE USERINFO PIN=${pin}\tName=${name}\tPri=${pri}\tCard=${card}\tGrp=${grp}`;

            for (const targetDevice of otherDevicesRes.rows) {
              const targetSn = targetDevice.serial_number;
              await pool.query(
                `INSERT INTO biometric_device_commands (device_sn, command_type, command_payload, status)
                 VALUES ($1, 'SET_USER', $2, 'pending')`,
                [targetSn, cmdPayload]
              );
              console.log(`[BIOMETRIC] Queued user sync command for target device ${targetSn}`);
            }
          }
        }
      }
      return res.status(200).send('OK');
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
    // The payload may contain employee PIN/name/card data, so it is never logged.
    const zkTecoCmdStr = `C:${cmd.id}:${cmd.command_payload}`;
    console.log(`[BIOMETRIC] Sent command id=${cmd.id} type=${cmd.command_type} to device ${sn} (payloadLen=${String(cmd.command_payload).length})`);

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

    console.log(`[BIOMETRIC] Command execution result received from SN=${sn} (bodyLen=${rawBody.length})`);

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
           WHERE id = $3 AND device_sn = $4`,
          [status, line, cmdId, sn]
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
