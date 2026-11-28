# Employee biometric PIN management

Open an employee profile as a Super Admin to see **Biometric PIN: Set** or **Not set**. For enrolled employees, select **Show PIN** to compare the saved value with the SenseFace Device User ID. **Hide PIN**, navigating away, or waiting 30 seconds removes the value from view.

The server uses the application's existing Super Admin identity rule and checks fresh authentication. A regular user-management grant or a custom role with a matching name does not grant reveal access. Profile responses contain only the PIN status for authorized viewers.

The reveal endpoint returns one employee's PIN on demand and sends `Cache-Control: no-store`. Successful reveals follow the standard read policy and produce no audit entry.

To replace a PIN, enter the verified device user ID in **Edit Employee** and save. Leave the input blank to preserve the existing value.
