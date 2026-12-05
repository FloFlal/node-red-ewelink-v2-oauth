## README

Using the library [eWeLink API Next](https://github.com/nocmt/ewelink-api-next) which is based on the [Official API](https://coolkit-technologies.github.io/eWeLink-API/#/en/PlatformOverview).

### The nodes
![get-status](https://github.com/FloFlal/node-red-ewelink-v2-oauth/blob/1fa97bad4c02f6fb0daa6336ae2c8a89862b3d43/docs/images/ewelink-v2-get-status.png)
![get-home](https://github.com/FloFlal/node-red-ewelink-v2-oauth/blob/1fa97bad4c02f6fb0daa6336ae2c8a89862b3d43/docs/images/ewelink-v2-home.png)
![list-devices](https://github.com/FloFlal/node-red-ewelink-v2-oauth/blob/1fa97bad4c02f6fb0daa6336ae2c8a89862b3d43/docs/images/ewelink-v2-list-devices.png)
![set-status](https://github.com/FloFlal/node-red-ewelink-v2-oauth/blob/1fa97bad4c02f6fb0daa6336ae2c8a89862b3d43/docs/images/ewelink-v2-set-status.png)
![event-messages](https://github.com/FloFlal/node-red-ewelink-v2-oauth/blob/1fa97bad4c02f6fb0daa6336ae2c8a89862b3d43/docs/images/ewelink-v2-event-messages.png)

### Documentation

Full documentation here: (in progress) [/docs/index.md](https://github.com/FloFlal/node-red-ewelink-v2-oauth/blob/main/docs/index.md)

### Node Red eWeLink V2

The nodes developped in the project are meant to be used to communicate with the eWeLink cloud in order to manage the status of your devices from your node red server.

This impementation is using the OAuth authentication method put in place by eWeLink and we are not providing application id or application secret for it to work.
It means that to make it works for you, you will need to create an account in the eWeLink developper plateform and create your own application id and application secret.

### Security

Due to the OAuth authentication method, the nodes are NOT saving any login or password to eWeLink. Using the application id and application secret, the nodes are requesting tokens to eWeLink, that are those tokens that are stored in the nodes.

### Token persistence across restarts

When the access token is refreshed, the new tokens are also saved in a dedicated cache file `<userDir>/ewelink_auth_<nodeId>.json` (where `<userDir>` is the Node-RED user directory, usually `~/.node-red` or `/data` in Docker). Without this file, the refreshed tokens would be lost when Node-RED restarts and the node would fall back to expired tokens.

This cache file is protected with the same level of security as Node-RED itself:

- **Encrypted** with the Node-RED credential secret (`credentialSecret`), using the same scheme as `flows_cred.json` (AES-256-CTR). If Node-RED credential encryption is explicitly disabled, the cache file is written unencrypted, matching the behavior of `flows_cred.json` in that configuration.
- **File permissions restricted to `0600`** (readable/writable only by the user running Node-RED) on Linux and macOS. See the [Windows security limitation](#windows-security-limitation) below for Windows specifics.
- Written **atomically** (temporary file + rename) to avoid a partially written file after a crash.

Do not commit or share the `flows_cred.json`, `.config.runtime.json` or `ewelink_auth_*.json` files. It is also recommended to exclude them from backups accessible to third parties.

#### Windows security limitation

On Linux and macOS, the token cache file (like `flows_cred.json`) is protected by the `0600` file permission, so only the user running Node-RED can read it. Windows does not have POSIX file permissions: Node-RED cannot restrict the file to `0600`, and the `chmod` call only affects the read-only flag. The file appears with an emulated `0666` mode, and its effective protection relies entirely on the NTFS ACLs inherited from the directory it lives in.

In practice this means that on Windows, any local user or process that can read the Node-RED data directory (for example a shared folder, a network drive, or a directory with permissive ACLs) can also read `flows_cred.json`, `.config.runtime.json` and the eWeLink token cache files, and can decrypt the tokens with the credential secret stored next to them.

To limit this exposure on Windows:

- keep the Node-RED user directory inside the profile of the user running Node-RED (its ACLs already restrict access to that user),
- do not host the Node-RED data directory on a shared or network drive,
- for strict `0600` enforcement, run Node-RED in Docker or on a Linux host, where the POSIX permissions apply.

The same limitation applies to the native Node-RED credential storage itself (`flows_cred.json`), so the eWeLink nodes are never less protected than your other Node-RED credentials.

#### Using an environment variable for the credential secret

By default, Node-RED generates and stores the credential secret in `.config.runtime.json`, next to the flows. For an extra layer of protection (e.g. in Docker deployments), you can provide your own secret through an environment variable. In your `settings.js` file, set:

```javascript
credentialSecret: process.env.NODE_RED_CREDENTIAL_SECRET,
```

Then start Node-RED with the variable defined (e.g. `docker run -e NODE_RED_CREDENTIAL_SECRET=my-long-random-secret ...`). With this setup, the key used to encrypt `flows_cred.json` and the eWeLink token cache files is not stored on disk, so files alone are not enough to decrypt the tokens. Note that changing `credentialSecret` invalidates previously stored credentials, so you will need to re-authenticate the eWeLink nodes once after switching.

### Limitation

Using this method of authentication and personal tokens, eWeLink is limiting the number of actions you can perform with their API. Those limitation are not related to the nodes and currently (in Dec 2023), we are limited to the following endpoint:
| Endpoint | Name | Description |
| -------- | ---- | ----------- |
| POST@/v2/user/oauth/token | Apply for third-party authorization credentials interface | After the user is authorized to log in, the code is returned, and the platform gets the code to obtain the user's token |
| GET@/v2/family | Get home and room List | There is at least 1 family under the user account |
| POST@/v2/user/refresh | Refresh Token | "Access Token" expires in 30 days (for security reasons). At this time, you can use "Refresh Token" to refresh to obtain "Access Token" instead of logging in again. |
| GET@/v2/device/thing | Get Thing List | Get all the group and device information under the specified family ID |
| DELETE@/v2/user/oauth/token | Unbind third party accounts | Unbind third party accounts |
| POST@/v2/device/thing | Get Specified Things list | Get information about a specified group or device |
| GET@/v2/device/thing/status | Get Device or Group Status | Get the status of a single device or a single group, such as switch status, etc. |
| POST@/v2/device/thing/status | Update the Status of a Device or Group | Set the status of the device or group, such as switch status, etc. |
| POST@/v2/device/thing/batch-status | Update the Status of Multiple Devices or Groups | Set the status of devices or groups in batches, such as switch status, etc. |

I have made the choice to not implement all calls in nodes, as for example the update of multiple status of multiple devices or groups, as it can easily be split in multiple update of status of a device or group.
