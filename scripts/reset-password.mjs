import {administerAccount} from './create-owner.mjs';

administerAccount('resetPassword').catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
