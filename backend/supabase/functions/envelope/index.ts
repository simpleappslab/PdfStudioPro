import * as PDFLib from 'npm:pdf-lib@1.17.1';
import {envelopeHandler} from '../_shared/envelope-handler.mjs';

Deno.serve(envelopeHandler(Deno.env.toObject(), {PDFLib}));
