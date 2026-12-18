import { Mailkube } from '@mailkube/mailkube-node';
import { Logger } from '@nestjs/common';
import { CommonConstants } from './common.constant';
import { EmailDto } from './dtos/email.dto';
import { fetchSecrets } from './utils/secretLoader.util';

export const sendWithMailkube = async (emailDto: EmailDto): Promise<boolean> => {
  try {
    const secrets = await fetchSecrets(CommonConstants.MAILKUBE_API_KEY);
    const apiKey = secrets.MAILKUBE_API_KEY ?? process.env.MAILKUBE_API_KEY;

    if (!apiKey) {
      throw new Error('Missing MAILKUBE_API_KEY in secret payload.');
    }

    const client = new Mailkube({ apiKey });

    const response = await client.emails.send({
      from: emailDto.emailFrom,
      to: emailDto.emailTo,
      subject: emailDto.emailSubject,
      text: emailDto.emailText,
      html: emailDto.emailHtml,
      attachments: emailDto.emailAttachments?.map((attachment) => ({
        filename: attachment.filename,
        content: attachment.content,
        contentType: attachment.contentType
      }))
    });

    return Boolean(response.id);
  } catch (error) {
    Logger.error('Error while sending email with Mailkube', error);
    return false;
  }
};
