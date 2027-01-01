import {accountHandler} from '../_shared/account-handler.mjs';

Deno.serve(accountHandler(Deno.env.toObject()));
