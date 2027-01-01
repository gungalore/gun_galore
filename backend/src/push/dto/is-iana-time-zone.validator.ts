import {
  ValidationArguments,
  ValidationOptions,
  registerDecorator,
} from 'class-validator';
import { isValidIanaTimeZone } from '../push-policy';

/**
 * Validates a string against the platform's IANA timezone database (Intl).
 * Used by both PUT /push/preferences and the optional timezone on
 * POST /push/subscribe so a bad zone is a 400 at the API edge, never a cron
 * crash later.
 */
export function IsIanaTimeZone(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isIanaTimeZone',
      target: object.constructor,
      propertyName: propertyName as string,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return isValidIanaTimeZone(value);
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} must be a valid IANA time zone`;
        },
      },
    });
  };
}
