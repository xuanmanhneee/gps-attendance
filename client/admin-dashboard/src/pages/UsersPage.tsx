import { UsersPanel } from '../components/users/UsersPanel';
import { useUnits } from '../hooks/useUnits';
import { useUsers } from '../hooks/useUsers';

/**
 * Route `/users` — chưa có nghiệp vụ, chỉ giữ chỗ để navigation không chết.
 */
const UsersPage = () => {
  const usersState = useUsers();
  const { units } = useUnits();

  return <UsersPanel usersState={usersState} units={units} />;
};

export default UsersPage;
