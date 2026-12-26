const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

module.exports = {
    wsClient: null,

    handlePromiseCall(callPromise, msg, send) {
        callPromise.then(resp => {
            if(resp.error === 0) {
                send({payload: resp.data});
            } else {
                send({payload: {
                    error: resp.error,
                    msg: resp.msg
                }});
            }
        }).catch(error => {
            send({payload: {
                error: -1,
                msg: "An error occured during the call to ewelink: " + error
            }});
        });
    },

	handleEwelinkResponse(RED, nodeAuth, msg, send, callback) {
		const client = nodeAuth.getClient();
        
        if(client && client.appId) {

            const currentTime = (new Date()).getTime();

            if (client.atExpiredTime <= currentTime) {
                // it is time to renew at and rt
                client.user.refreshToken({rt: client.rt}).then(resp => {
                    if(resp.error === 0) {
                        // save access token and refresh token in the node credentials
                        nodeAuth.credentials.at = resp.data.at;
                        nodeAuth.credentials.rt = resp.data.rt;

                        // if we have expriation time save it, otherwise set to 30 days for at and 60 days for rt
                        nodeAuth.credentials.atExpiredTime = resp.data?.atExpiredTime || currentTime + (24*60*60*1000*29);
                        nodeAuth.credentials.rtExpiredTime = resp.data.rtExpiredTime || currentTime + (24*60*60*1000*59);

                        RED.nodes.addCredentials(nodeAuth.id, nodeAuth.credentials);

                        try {
                            this.writeTokenCache(RED, nodeAuth.id, {
                                at: nodeAuth.credentials.at,
                                rt: nodeAuth.credentials.rt,
                                atExpiredTime: nodeAuth.credentials.atExpiredTime,
                                rtExpiredTime: nodeAuth.credentials.rtExpiredTime
                            });
                        } catch (err) {
                            console.log('ewelink: failed to persist the refreshed tokens: ' + err);
                        }

                        client.at = nodeAuth.credentials.at;
                        client.rt = nodeAuth.credentials.rt;
                        client.atExpiredTime = nodeAuth.credentials.atExpiredTime;

                        const callPromise = callback(client);
                        this.handlePromiseCall(callPromise, msg, send);
                    } else {
                        console.log("Error during refresh of the token with code [" + resp.error + "]: " + resp.msg);
                    }
                }).catch(error => {
                    console.log("Error during refresh of the token: " + error);
                });
            } else {
                const callPromise = callback(client);
                this.handlePromiseCall(callPromise, msg, send);
            }
        } else {
            send({payload: {
                error: -2,
                msg: "There is an error to retreive the client to call eWeLink !"
            }});
        }
	},

    getTokenCacheFilePath(RED, nodeId) {
        const userDir = RED.settings && RED.settings.userDir;
        if (!userDir) {
            return null;
        }
        return path.join(userDir, 'ewelink_auth_' + nodeId + '.json');
    },

    resolveCredentialSecret(RED) {
        if (!RED.settings) {
            return undefined;
        }
        const readers = [];
        if (typeof RED.settings.get === 'function') {
            readers.push(() => RED.settings.get('credentialSecret'));
            readers.push(() => RED.settings.get('_credentialSecret'));
        }
        readers.push(() => RED.settings.credentialSecret);
        readers.push(() => RED.settings._credentialSecret);
        for (const read of readers) {
            try {
                const value = read();
                if (value === false) {
                    return false;
                }
                if (value) {
                    return value;
                }
            } catch (err) {
                // this source is not available in the current runtime context
            }
        }
        return undefined;
    },

    encryptTokenCache(RED, tokens) {
        const secret = this.resolveCredentialSecret(RED);
        if (secret === false) {
            return tokens;
        }
        if (!secret) {
            return null;
        }
        const key = crypto.createHash('sha256').update(String(secret)).digest();
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv('aes-256-ctr', key, iv);
        return {
            '$': iv.toString('hex') + cipher.update(JSON.stringify(tokens), 'utf8', 'base64') + cipher.final('base64')
        };
    },

    decryptTokenCache(RED, content) {
        if (!content || !content.$) {
            return content;
        }
        const secret = this.resolveCredentialSecret(RED);
        if (!secret) {
            throw new Error('unable to resolve the Node-RED credential secret to decrypt the token cache');
        }
        const key = crypto.createHash('sha256').update(String(secret)).digest();
        const iv = Buffer.from(content.$.substring(0, 32), 'hex');
        const decipher = crypto.createDecipheriv('aes-256-ctr', key, iv);
        const decrypted = decipher.update(content.$.substring(32), 'base64', 'utf8') + decipher.final('utf8');
        return JSON.parse(decrypted);
    },

    readTokenCache(RED, nodeId) {
        const cachePath = this.getTokenCacheFilePath(RED, nodeId);
        if (!cachePath || !fs.existsSync(cachePath)) {
            return null;
        }
        const content = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        const tokens = this.decryptTokenCache(RED, content);
        if (!tokens || (!tokens.at && !tokens.rt)) {
            return null;
        }
        return tokens;
    },

    writeTokenCache(RED, nodeId, tokens) {
        const cachePath = this.getTokenCacheFilePath(RED, nodeId);
        if (!cachePath) {
            console.log('ewelink: unable to resolve the user directory, refreshed tokens will not be persisted');
            return;
        }
        const payload = this.encryptTokenCache(RED, tokens);
        if (payload === null) {
            console.log('ewelink: unable to resolve the Node-RED credential secret, refreshed tokens will not be persisted');
            return;
        }
        const tmpPath = cachePath + '.tmp';
        fs.writeFileSync(tmpPath, JSON.stringify(payload), { mode: 0o600 });
        fs.chmodSync(tmpPath, 0o600);
        fs.renameSync(tmpPath, cachePath);
    },

    getWssClient(credentials) {
        console.log('Get WS client');
        const ewelinkApi = require('ewelink-api-next').default;

        if (this.wsClient || this.wsClient === null) {
            this.wsClient = new ewelinkApi.Ws({
                appId: credentials.appId,
                appSecret: credentials.appSecret,
                region: credentials.region
            });
        }

        return this.wsClient;
    },
    
    getBasicClient(credentials) {
        const ewelinkApi = require('ewelink-api-next').default;

        let logObj = console;
        try {
            logObj = ewelinkApi.createLogger(credentials.region);
        } catch (err) {
            console.log('ewelink: unable to create the eWeLink api logger, falling back to the console: ' + err.message);
        }

        return new ewelinkApi.WebAPI({
            appId: credentials.appId,
            appSecret: credentials.appSecret,
            region: credentials.region,
            logObj: logObj
        });
    },

	genericGetClient (credentials) {
        if(credentials.displayName) {
            const client = this.getBasicClient(credentials);

            client.at = credentials.at;
            client.rt = credentials.rt;
            client.atExpiredTime = credentials.atExpiredTime;
            client.rtExpiredTime = credentials.rtExpiredTime;

            return client;
        } else {
            return {};
        }
    }
}
