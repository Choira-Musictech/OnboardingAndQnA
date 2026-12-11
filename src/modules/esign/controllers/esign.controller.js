// ==================================================================
// E-sign controller - thin request dispatching and response formatting.
// ==================================================================
import { env } from '../../../config/env.js';
import { ok } from '../../../shared/response.js';
import { applicationPdfService } from '../services/applicationPdf.service.js';
import { EMSIGNLOG_STORE, esignService, RETURN_PARAMS } from '../services/esign.service.js';

// The member's own application form, exactly as it will be sent for signing.
export const preview = async (req, res, next) => {
  try {
    const { pdf, data } = await applicationPdfService.generate(req.user.id, { ip: req.ip });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="IPRS-Application-${data.applicationNo}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
};

export const start = async (req, res, next) => {
  try {
    const data = await esignService.start(req.user.id, { ip: req.ip });
    return ok(res, { data });
  } catch (err) {
    return next(err);
  }
};

export const status = async (req, res, next) => {
  try {
    const data = await esignService.getStatus(req.user.id);
    return ok(res, { data });
  } catch (err) {
    return next(err);
  }
};

// emSigner or DocuSign sends the member's browser here after signing (DocuSign adds ?event=..., which
// is ignored - the status is always asked of the provider). The member is always forwarded to the
// frontend's result page, which reads the real status from GET /esign/status.
export const providerReturn = async (req, res, next) => {
  try {
    // ?emsignlog=<id> is an emSigner row in EmSignLog; ?esign=<id> a row in App_Accounts_ESign.
    const logId = req.query[RETURN_PARAMS.EMSIGNLOG] ?? req.body?.[RETURN_PARAMS.EMSIGNLOG];
    const result =
      logId != null
        ? await esignService.handleProviderReturn(logId, EMSIGNLOG_STORE)
        : await esignService.handleProviderReturn(req.query[RETURN_PARAMS.ESIGN] ?? req.body?.[RETURN_PARAMS.ESIGN]);
    const target = new URL(env.ESIGN_RESULT_URL);
    target.searchParams.set('status', result);
    return res.redirect(302, target.toString());
  } catch (err) {
    return next(err);
  }
};
