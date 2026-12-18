import * as PDFLib from 'npm:pdf-lib@1.17.1';
import {signerHandler} from '../_shared/signer-handler.mjs';

Deno.serve(signerHandler(Deno.env.toObject(), {PDFLib}));
