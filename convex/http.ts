import {httpRouter} from 'convex/server';
import {callback} from './gmail';
import {worker} from './vendtyHttp';

const http=httpRouter();
http.route({path:'/gmail/callback',method:'GET',handler:callback});
for(const path of ['claim','checkpoint','heartbeat','upload','complete','fail','closures'])http.route({path:`/vendty/${path}`,method:'POST',handler:worker});
export default http;
