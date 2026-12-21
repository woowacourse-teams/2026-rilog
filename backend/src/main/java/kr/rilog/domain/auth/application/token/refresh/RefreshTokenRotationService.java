package kr.rilog.domain.auth.application.token.refresh;

import kr.rilog.domain.auth.application.token.AuthTokenPair;
import kr.rilog.domain.auth.application.token.AuthTokenPairIssuer;
import kr.rilog.domain.auth.application.port.token.RefreshSessionStore;
import kr.rilog.domain.auth.application.port.token.RefreshTokenHasher;
import kr.rilog.domain.auth.entity.RefreshSession;
import kr.rilog.domain.auth.exception.AuthErrorInformation;
import kr.rilog.domain.auth.exception.AuthException;
import kr.rilog.domain.user.entity.OnboardingStatus;
import kr.rilog.domain.user.entity.User;
import kr.rilog.domain.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.LocalDateTime;

import static kr.rilog.domain.auth.exception.AuthErrorInformation.EXPIRED_REFRESH_TOKEN;
import static kr.rilog.domain.auth.exception.AuthErrorInformation.INVALID_REFRESH_TOKEN;

@Service
@RequiredArgsConstructor
public class RefreshTokenRotationService {

    private final RefreshTokenHasher refreshTokenHasher;
    private final RefreshSessionStore refreshSessionStore;
    private final UserRepository userRepository;
    private final AuthTokenPairIssuer authTokenPairIssuer;
    private final Clock clock;

    @Transactional(noRollbackFor = RefreshRejectedException.class)
    public AuthTokenPair rotate(RefreshToken refreshToken) {
        String tokenHash = refreshTokenHasher.hash(refreshToken);
        RefreshSession currentSession = refreshSessionStore.consume(tokenHash)
                .orElseThrow(() -> new RefreshRejectedException(INVALID_REFRESH_TOKEN));
        LocalDateTime now = LocalDateTime.now(clock);

        validateExpired(currentSession, now);
        User user = userRepository.findById(currentSession.getUserId())
                .orElseThrow(() -> new RefreshRejectedException(INVALID_REFRESH_TOKEN));
        validateRefreshable(user);

        return authTokenPairIssuer.issue(user);
    }

    private void validateExpired(RefreshSession currentSession, LocalDateTime now) {
        if (currentSession.isExpired(now)) {
            throw new RefreshRejectedException(EXPIRED_REFRESH_TOKEN);
        }
    }

    private void validateRefreshable(User user) {
        if (user.getOnboardingStatus() != OnboardingStatus.COMPLETED || !StringUtils.hasText(user.getSlug())) {
            throw new RefreshRejectedException(INVALID_REFRESH_TOKEN);
        }
    }

    private static final class RefreshRejectedException extends AuthException {

        private RefreshRejectedException(AuthErrorInformation errorInformation) {
            super(errorInformation);
        }
    }

}
