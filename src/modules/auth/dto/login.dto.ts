import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin', description: 'Seeded usernames: superadmin, admin, operator' })
  @IsString()
  @IsNotEmpty()
  username!: string;

  @ApiProperty({ example: 'admin123', description: 'Password for the user' })
  @IsString()
  @IsNotEmpty()
  password!: string;
}
