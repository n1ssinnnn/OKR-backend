import { auth } from '../../packages/auth/auth';
import { UserRepository } from '../../packages/repositories/user-repo';
import { OrganizationRepository } from '../../packages/repositories/organization-repo';
import { CycleRepository } from '../../packages/repositories/cycle-repo';
import { ObjectiveRepository } from '../../packages/repositories/objective-repo';
import { KeyResultRepository } from '../../packages/repositories/key-result-repo';
import { ObjectiveCommentRepository } from '../../packages/repositories/objective-comment-repo';
import { KeyResultCheckInRepository } from '../../packages/repositories/key-result-check-in-repo';
import { AuthService } from '../../packages/services/auth-service';
import { UserService } from '../../packages/services/user-service';
import { ObjectiveService } from '../../packages/services/objective-service';
import { ObjectiveCommentService } from '../../packages/services/objective-comment-service';
import { KeyResultService } from '../../packages/services/key-result-service';
import { CheckInService } from '../../packages/services/check-in-service';

// Repos
const userRepository = new UserRepository();
const organizationRepository = new OrganizationRepository();
const cycleRepository = new CycleRepository();
const objectiveRepository = new ObjectiveRepository();
const keyResultRepository = new KeyResultRepository();
const objectiveCommentRepository = new ObjectiveCommentRepository();
const keyResultCheckInRepository = new KeyResultCheckInRepository();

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

const objectiveCommentService = new ObjectiveCommentService(
  objectiveCommentRepository,
  objectiveRepository,
);

const keyResultService = new KeyResultService(
  keyResultRepository,
  keyResultCheckInRepository,
  objectiveRepository,
  cycleRepository,
  userRepository,
);

const checkInService = new CheckInService(
  keyResultRepository,
  keyResultCheckInRepository,
  objectiveRepository,
  cycleRepository,
);

export {
  authService,
  userService,
  objectiveService,
  objectiveCommentService,
  keyResultService,
  checkInService,
};
