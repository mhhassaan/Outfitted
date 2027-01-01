import { ValidationError, ValidationPipe } from '@nestjs/common';
import { ApiError } from './api-error';
import { plainRuleMessage } from './plain-message';

/** class-validator default texts start with the property name ("comment must be a string"); a custom text does not. */
function isDefault(rule: string, text: string, property: string): boolean {
  return rule === 'whitelistValidation' ? text.startsWith('property ') : text.startsWith(`${property} `) || text.startsWith('each value in ');
}

export function flattenValidationErrors(errors: ValidationError[], prefix = ''): { field: string; message: string }[] {
  const out: { field: string; message: string }[] = [];
  for (const e of errors) {
    const field = prefix ? `${prefix}.${e.property}` : e.property;
    if (e.constraints) {
      const missing = e.value === undefined || e.value === null || e.value === '';
      const rules = Object.entries(e.constraints);
      // A missing value breaks every rule of the field at once: give one message. A custom "required" text wins.
      const shown = missing && !rules.some(([rule]) => rule === 'whitelistValidation') ? rules.filter(([rule]) => rule === 'isNotEmpty' || rule === 'isDefined') : rules;
      const list = shown.length ? shown : rules.slice(0, 1);
      for (const message of new Set(list.map(([rule, text]) => (isDefault(rule, text, e.property) ? plainRuleMessage(field, rule, text, missing) : text)))) out.push({ field, message });
    }
    if (e.children?.length) out.push(...flattenValidationErrors(e.children, field));
  }
  return out;
}

/** class-validator DTO validation: whitelist, reject unknown properties, 400 VALIDATION_FAILED (NFR-SEC-13). */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: (errors) => ApiError.validation(flattenValidationErrors(errors)),
  });
}
