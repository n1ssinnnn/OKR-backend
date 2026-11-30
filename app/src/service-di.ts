import { auth } from '../../packages/auth/auth';
import { UserRepository } from '../../packages/repositories/user-repo';
import { OrganizationRepository } from '../../packages/repositories/organization-repo';
import { CycleRepository } from '../../packages/repositories/cycle-repo';
import { ObjectiveRepository } from '../../packages/repositories/objective-repo';
import { KeyResultRepository } from '../../packages/repositories/key-result-repo';
import { AuthService } from '../../packages/services/auth-service';
import { UserService } from '../../packages/services/user-service';
import { ObjectiveService } from '../../packages/services/objective-service';

// Repos
const userRepository = new UserRepository();
const organizationRepository = new OrganizationRepository();
const cycleRepository = new CycleRepository();
const objectiveRepository = new ObjectiveRepository();
const keyResultRepository = new KeyResultRepository();

// Hash with Better Auth's configured hasher so created users can sign in normally
const hashPassword = async (password: string) => (await auth.$context).password.hash(password);

// Services
const authService = new AuthService(auth);
const userService = new UserService(userRepository, organizationRepository, hashPassword, auth);

const objectiveService = new ObjectiveService(
  objectiveRepository,
  cycleRepository,
  userRepository,
  keyResultRepository,
);

export { authService, userService, objectiveService };
