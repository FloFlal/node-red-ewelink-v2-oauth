const helper = require("node-red-node-test-helper");
const authNode = require("../src/ewelink-auth/ewelink-auth.js");
const util = require("../src/ewelink-util/ewelink-util.js");
const sinon = require('sinon');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CREDENTIAL_SECRET = 'test-credential-secret';

describe('eWeLink token persistence tests', () => {
    let userDir;

    beforeEach(() => {
        userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ewelink-test-'));
        helper.settings({ userDir: userDir, credentialSecret: CREDENTIAL_SECRET });
    });

    afterEach(() => {
        helper.unload();
        fs.rmSync(userDir, { recursive: true, force: true });
    });

    after(() => {
        helper.settings({ userDir: undefined, credentialSecret: undefined });
    });

    it('Should still use the refreshed tokens after a restart of Node-RED', done => {
        const user = { refreshToken: () => { }};
        const userStub = sinon.stub(user, 'refreshToken').callsFake(() => Promise.resolve({
            error: 0,
            data: {
                at: 'newAt',
                rt: 'newRt',
                atExpiredTime: (new Date()).getTime() + (24*60*60*1000*29),
                rtExpiredTime: (new Date()).getTime() + (24*60*60*1000*59)
            },
            msg: null
        }));

        const client = {
            user: {},
            displayName: 'displayName',
            appId: 'appId',
            appSecret: 'appSecret',
            region: 'eu',
            atExpiredTime: (new Date()).getTime() - (24*60*60*1000),
            rtExpiredTime: (new Date()).getTime() + (24*60*60*1000),
            at: 'atToken',
            rt: 'rtToken'
        };
        const clientStub = sinon.stub(client, "user").value(user);
        const utilStub = sinon.stub(util, 'getBasicClient').callsFake(() => client);

        const flow = [
            { id: 'n1', type: 'ewelink-auth' }
        ];

        const expiredAt = (new Date()).getTime() - (24*60*60*1000);
        const initialCredentials = {
            n1: {
                displayName: 'displayName',
                appId: 'appId',
                appSecret: 'appSecret',
                region: 'eu',
                atExpiredTime: expiredAt,
                rtExpiredTime: (new Date()).getTime() + (24*60*60*1000),
                at: 'atToken',
                rt: 'rtToken'
            }
        };

        const RED = {
            nodes: {
                addCredentials: function (id, credentials) {
                    return;
                }
            },
            settings: {
                userDir: userDir,
                get: key => (key === 'credentialSecret' ? CREDENTIAL_SECRET : undefined)
            }
        }

        helper.load(authNode, flow, initialCredentials, () => {
            const n1 = helper.getNode('n1');

            util.handleEwelinkResponse(RED, n1, {payload: 'test'}, () => {}, () => {
                const cachePath = path.join(userDir, 'ewelink_auth_n1.json');
                const cachedContent = JSON.parse(fs.readFileSync(cachePath, 'utf8'));

                try {
                    if (!cachedContent.$) throw new Error('Expected the token cache to be encrypted, got: ' + JSON.stringify(cachedContent));
                    if (process.platform !== 'win32') {
                        const actualMode = fs.statSync(cachePath).mode & 0o777;
                        if (actualMode !== 0o600) throw new Error('Expected the token cache file to be readable only by the owner, got mode: ' + actualMode.toString(8));
                    }
                    if (JSON.stringify(cachedContent).includes('newAt')) throw new Error('Expected the token cache not to contain the tokens in clear text');
                } catch (err) {
                    userStub.restore();
                    clientStub.restore();
                    utilStub.restore();
                    done(err);
                    return;
                }

                helper.unload().then(() => {
                    helper.load(authNode, flow, initialCredentials, () => {
                        const restartedNode = helper.getNode('n1');
                        const restartedClient = restartedNode.getClient();

                        try {
                            if (restartedClient.at !== 'newAt') throw new Error("Expected the refreshed access token to be used after restart, got: " + restartedClient.at);
                            if (restartedClient.rt !== 'newRt') throw new Error("Expected the refreshed refresh token to be used after restart, got: " + restartedClient.rt);
                            if (restartedClient.atExpiredTime === undefined || restartedClient.atExpiredTime <= expiredAt) throw new Error("Expected the refreshed access token expiration time to be used after restart");

                            userStub.restore();
                            clientStub.restore();
                            utilStub.restore();

                            done();
                        } catch (err) {
                            userStub.restore();
                            clientStub.restore();
                            utilStub.restore();

                            done(err);
                        }
                    });
                });

                return Promise.resolve({error: 0, data: 'test'});
            });
        });
    });
});
