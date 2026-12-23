import {convertHandler} from '../_shared/convert-handler.mjs';

Deno.serve(convertHandler(Deno.env.toObject()));
